# Анализ кодовой базы: баги, проблемы, недоработки

> Дата анализа: 2026-05-31  
> Охват: `monitoring_agent.py`, `server/routes.ts`, `server/websocket.ts`, `server/services/MonitoringService.ts`, `server/services/MetricsAggregationService.ts`, `server/services/ReminderService.ts`, `server/services/TelegramService.ts`, `server/services/BackupService.ts`, `server/services/AuditService.ts`, `server/background-jobs.ts`, `server/storage.ts`, `server/auth.ts`, `server/session.ts`, `server/crypto.ts`, `server/middleware/audit.ts`, `server/index.ts`, `shared/schema.ts`, `client/src/lib/queryClient.ts`, `client/src/hooks/useWebSocket.ts`, `client/src/components/ServersModule.tsx`, `client/src/components/AdminModule.tsx`, `client/src/components/ScriptsModule.tsx`, `client/src/components/SitesModule.tsx`, `client/src/components/DashboardModule.tsx`

---

## КРИТИЧЕСКИЕ БАГИ

### 1. ✅ ИСПРАВЛЕНО Docker-триггеры никогда не срабатывают

**Файл:** `server/routes.ts`, `evaluateTriggersInternal`

В основной функции оценки триггеров (`evaluateTriggersInternal`) `switch (trigger.metricType)` обрабатывает `cpu`, `ram`, `disk`, `network_rx`, `network_tx`, `disk_io_read`, `disk_io_write`, `process` — но **нет `case "docker"`**. Если пользователь создал триггер с типом `docker`, значение `currentValue` остаётся `0`, условие никогда не выполняется, алерт не отправляется никогда.

При этом в `MonitoringService.evaluateTriggers` кейс `"docker"` есть — это усиливает путаницу (см. п. 4).

**Следствие:** Весь функционал Docker-триггеров ("уведомлять когда контейнер упал") молча не работает.

---

### 2. ✅ ИСПРАВЛЕНО Несоответствие единиц измерения `duration` в двух реализациях

**Файл:** `server/routes.ts` vs `server/services/MonitoringService.ts`

В `evaluateTriggersInternal` (routes.ts, строка ~333):
```typescript
const durationMs = trigger.duration * 60 * 1000; // трактует duration как МИНУТЫ
```

В `MonitoringService.evaluateTriggers` (строка ~215):
```typescript
const requiredMs = trigger.duration * 1000; // трактует duration как СЕКУНДЫ
```

Расхождение в 60 раз. Если `duration = 5`, в routes.ts это 5 минут, в MonitoringService — 5 секунд.

---

### 3. ✅ ИСПРАВЛЕНО Несоответствие оператора условия `"="` vs `"=="`

**Файл:** `server/routes.ts` vs `server/services/MonitoringService.ts`

В `evaluateTriggersInternal` (routes.ts):
```typescript
case "=":
  conditionMet = currentValue === trigger.threshold;
```

В `MonitoringService.evaluateTriggers`:
```typescript
case "==":
  conditionMet = currentValue === trigger.threshold;
```

Если в БД сохранено `"="`, MonitoringService его не обработает. Если `"=="`, то routes.ts не обработает. Реальное поведение зависит от того, какое значение сохраняет фронтенд при создании триггера, а вторая реализация гарантированно сломана для таких триггеров.

---

### 4. ✅ ИСПРАВЛЕНО `MonitoringService.evaluateTriggers` — мёртвый код с другой логикой

**Файл:** `server/services/MonitoringService.ts`

Метод `evaluateTriggers` нигде не вызывается. В коде используется `evaluateTriggersAsync` → `evaluateTriggersInternal` из `routes.ts`. MonitoringService-версия содержит другую логику (другие единицы duration, другой оператор `==`, нет network_rx/tx, нет disk_io, есть docker).

Мёртвый код с расходящейся логикой — источник путаницы и риск ошибок при рефакторинге.

---

### 5. ✅ ИСПРАВЛЕНО Стриминг логов Docker-контейнеров не работает (type mismatch)

**Файл:** `monitoring_agent.py` строка ~420 / `server/websocket.ts` строка ~618

Агент отправляет события потоковых логов с типом:
```python
'type': 'logs_stream_output'
```

Сервер в `websocket.ts` обрабатывает:
```typescript
case 'log_stream':   // строка 618
```

Типы `logs_stream_output` и `log_stream` — разные строки. Сервер никогда не получит этот тип сообщения в нужном обработчике: он попадёт в ветку `default` и будет проигнорирован. Клиент никогда не получит поток логов контейнера.

---

### 6. ✅ ИСПРАВЛЕНО `terminal_exit` от агента не обрабатывается сервером

**Файл:** `server/websocket.ts`

Агент при завершении PTY-сессии отправляет `type: "terminal_exit"`. В `websocket.ts` нет `case 'terminal_exit'` — сообщение уходит в `default`/игнорируется. Клиент не узнаёт о том, что терминальная сессия завершилась на стороне агента (например, из-за `exit` в shell). Визуальное состояние терминала в браузере зависнет в "активном" режиме.

---

## СЕРЬЁЗНЫЕ ПРОБЛЕМЫ

### 7. ✅ ИСПРАВЛЕНО Потеря состояния триггеров при перезапуске сервера

**Файл:** `server/routes.ts`, строки 71–73

```typescript
const triggerCooldowns    = new Map<string, number>();
const triggerConditionMet = new Map<string, number>();
const activeAlerts        = new Map<string, string>();
```

Все три Map — модульные переменные в памяти. При перезапуске процесса:
- `triggerCooldowns` — сброс: первое же превышение порога сразу вышлет алерт (даже если он уже был отправлен минуту назад).
- `triggerConditionMet` — сброс: duration-счётчик обнулится, триггеры с `duration > 0` снова ждут полный период.
- `activeAlerts` — сброс: **recovery-уведомления никогда не будут отправлены** для алертов, активных в момент рестарта. Алерты в БД останутся без `resolvedAt` навсегда.

---

### 8. ✅ ИСПРАВЛЕНО `triggerConditionMet` не начинает отсчёт если cooldown не прошёл

**Файл:** `server/routes.ts`, строки 318–330

```typescript
if (!firstMetTime) {
  if (timeSinceLastAlert >= COOLDOWN_DURATION) {   // cooldown = 5 минут
    triggerConditionMet.set(trigger.id, now);
  }
}
```

Если условие триггера выполнилось, но с момента последнего алерта прошло менее 5 минут — отсчёт `duration` не начнётся. Это значит что после алерта следующий алерт не может прийти раньше чем через `cooldown (5мин) + duration`. Такое поведение нигде не документировано и, вероятно, неожиданно для пользователя.

---

### 9. ✅ ИСПРАВЛЕНО Fire-and-forget команды: результат теряется если клиент отключился

**Файл:** `server/routes.ts`, все endpoint'ы команд к агенту

Все ~40 команд (docker, process, cron, files, logs, services и т.д.) возвращают `{ success: true, commandId }` немедленно, не дожидаясь ответа агента. Результат приходит только через WebSocket-событие `command_result`. Если браузер закрыт, вкладка перезагружена или WS-соединение разорвано после отправки команды — результат теряется навсегда.

---

### 10. ✅ ИСПРАВЛЕНО Нет таймаута на получение результата команды у клиента

**Файл:** `server/websocket.ts` / `client/src/hooks/useWebSocket.ts`

Сервер отслеживает ACK-таймаут (5 секунд, 2 retry) — проверяет что агент подтвердил получение команды. Но **таймаута на получение `command_result`** нет ни на сервере, ни на клиенте. Долгие команды (`docker pull`, `apt upgrade`) будут вечно ждать на стороне UI. Пользователь не видит ни прогресс, ни ошибку.

---

### 11. ✅ ИСПРАВЛЕНО URL-сборка через `replace` — хрупкая конструкция

**Файл:** `monitoring_agent.py`, строки ~2478, ~2726, ~2822, ~3029

В четырёх местах:
```python
base_url = config['server_url'].replace('/api/metrics', '')
```

Если `server_url` настроен иначе (например, `https://host/metrics`, `https://host/api/v2/metrics`, или содержит несколько вхождений `/api/metrics`), `replace` либо ничего не заменит, либо заменит неверное место. В результате `send_update_result`, `auto_update`, `register_agent` будут отправлять запросы на неверный URL и молча получать 404.

---

### 12. ✅ ИСПРАВЛЕНО Отключённая SSL-верификация в агенте

**Файл:** `monitoring_agent.py`, строки ~3825, ~3940

```python
response = requests.post(..., verify=False)
# и для WebSocket:
sslopt = {"cert_reqs": ssl.CERT_NONE, "check_hostname": False}
```

SSL-верификация отключена глобально и жёстко прошита в код — нет возможности включить через конфигурацию. В production это означает уязвимость к MITM.

---

### 13. ✅ ИСПРАВЛЕНО API-ключ агента в URL WebSocket-соединения

**Файл:** `monitoring_agent.py`, строка ~3908

```python
self.ws_url = f"{ws_scheme}://{parsed.netloc}/ws-agent?api_key={api_key}"
```

API-ключ передаётся как query-параметр. Ключ будет виден в:
- access-логах сервера/nginx/прокси
- браузерной истории (если URL где-то отображается)
- системных логах ОС

Ключ также дублируется в заголовке `X-API-Key` (header). Его достаточно. Убрать из URL.

---

### 14. ✅ ИСПРАВЛЕНО `ReminderService`: triggerDate обновляется до подтверждения отправки Telegram

**Файл:** `server/services/ReminderService.ts`

В `processReminder` следующая дата срабатывания вычисляется и сохраняется в БД **до** того, как Telegram-сообщение успешно отправлено. Если `TelegramService.sendMessage` выбрасывает исключение или возвращает неуспех — reminder уже сдвинут на следующий цикл. Пользователь пропустит уведомление, но дата тихо продвинется вперёд.

---

### 15. ✅ ИСПРАВЛЕНО `MetricsAggregationService`: нет UNIQUE-ограничения на агрегированных метриках

**Файл:** `server/services/MetricsAggregationService.ts` / `shared/schema.ts`

В `aggregateHourly` после агрегации вызывается `deleteMetricsByDateRange`, после чего вставляется строка `aggregated_metric`. Индекс в схеме:
```typescript
serverPeriodIdx: index(...).on(table.serverId, table.periodType, table.periodStart)
```
— это обычный индекс, **не уникальный**. При рестарте сервера в середине цикла агрегации одни и те же временные окна агрегируются повторно — в таблице появляются дубликаты. Запросы аналитики начнут возвращать удвоенные значения.

---

### 16. ✅ ИСПРАВЛЕНО `MetricsAggregationService`: 720+ DB-запросов при старте на каждый сервер

**Файл:** `server/services/MetricsAggregationService.ts`

`runMetricsAggregation` последовательно вызывает `aggregateOldMetrics`, который итерирует 30 дней × 24 часа = 720 вызовов агрегации на **каждый** сервер. При 10+ серверах это 7200+ запросов к БД на старте, способных заблокировать соединения на несколько минут. Нет батчинга, нет параллелизации с лимитом concurrency.

---

### 17. ✅ ИСПРАВЛЕНО `handle_service_*` в агенте: `params['name']` передаётся в subprocess без санитизации

**Файл:** `monitoring_agent.py`, `handle_service_start`, `handle_service_stop`, `handle_service_restart` и аналоги

```python
subprocess.run(['systemctl', 'start', params['name']], check=True, timeout=60)
```

`params['name']` берётся напрямую из тела WS-команды от сервера. При использовании shell=False (список аргументов) инъекция через пробелы невозможна — это правильно. Однако имя сервиса не валидируется форматом (`[a-zA-Z0-9._-]+`). Аутентифицированный пользователь или скомпрометированный сервер может передать имя с Path traversal (`../../etc/shadow`) или пустую строку — systemctl может отреагировать непредсказуемо.

---

### 18. ✅ ИСПРАВЛЕНО `send_update_result` без HTTP-таймаута

**Файл:** `monitoring_agent.py`, функция `send_update_result`

Вызов `requests.post(...)` без параметра `timeout`. Если сервер не отвечает, вызов будет ждать бесконечно, блокируя поток выполнения.

---

### 19. ✅ ИСПРАВЛЕНО Таймер `schedule_update_check` не перезапускается при сбое

**Файл:** `monitoring_agent.py`, функция `schedule_update_check`

Используется `threading.Timer(interval, schedule_update_check, ...)`. Если внутри вызова возникает необработанное исключение, таймер не создаётся заново — проверки обновлений прекращаются навсегда до перезапуска агента. Нет try/finally с re-schedule.

---

### 20. ✅ ИСПРАВЛЕНО `completedCommands` Set растёт без ограничения (до `MAX_COMPLETED_ENTRIES`)

**Файл:** `server/websocket.ts`, строки ~98–118

`completedCommands` очищается только при превышении `MAX_COMPLETED_ENTRIES`, и только в периодическом cleanup. Логика очистки удаляет произвольные первые N элементов Set-а (итерацией). Set не упорядочен по времени — удаляются не "самые старые", а те, что идут первыми при итерации. При интенсивной нагрузке это может привести к неожиданным повторным доставкам результатов.

---

### 21. ✅ ИСПРАВЛЕНО Нет whitelist на `service/:action` и `system/:action`

**Файл:** `server/routes.ts`, строки ~3059 и ~3390

```typescript
action: `service.${action}`,   // action берётся прямо из URL-параметра
action: `system.${action}`,    // аналогично
```

Значение `action` пробрасывается без валидации. Аутентифицированный пользователь может отправить агенту произвольное действие вида `service.evil_command` или `system.reboot&&&rm -rf /`. Нужен whitelist допустимых действий.

---

### 22. ✅ ИСПРАВЛЕНО PID не валидируется перед отправкой агенту

**Файл:** `server/routes.ts`, строка ~3481

```typescript
params: { pid: parseInt(pid, 10), signal },
```

Если `pid` — нестроевое значение (например, `"../etc/passwd"`), `parseInt` вернёт `NaN`. Агент получит `pid: NaN` и может повести себя непредсказуемо. Нужна валидация через `z.number().int().positive()`.

---

## АРХИТЕКТУРНЫЕ НЕДОСТАТКИ

### 23. Дублирование логики оценки триггеров

Существуют две реализации одной функциональности:
- `evaluateTriggersInternal` в `server/routes.ts` — **активна**, используется везде
- `MonitoringService.evaluateTriggers` — **мёртвый код**

Они расходятся по: набору поддерживаемых metricType, единицам duration, операторам условий, наличию snooze-логики. Нужно оставить одну реализацию.

---

### 24. ✅ ИСПРАВЛЕНО Вся бизнес-логика триггеров в одном файле `routes.ts`

`evaluateTriggersInternal` со всей логикой Telegram, recovery, escalation, cooldown — находится внутри `routes.ts` (4000 строк). Это делает её невозможной для unit-тестирования изолированно.

---

### 25. In-memory Maps без персистентности = деградация после рестарта

Дополнение к п. 7. Все критические состояния хранятся только в памяти:
- `pendingAcks` — ACK-ожидания (websocket.ts)
- `triggerCooldowns`, `triggerConditionMet`, `activeAlerts` (routes.ts)
- `agentConnections`, `browserClients`, `pendingCommands` (websocket.ts)

Blue/green деплой, OOM-рестарт, плановое обновление — всё это приводит к кратковременной потере состояния с описанными выше последствиями.

---

### 26. ✅ ИСПРАВЛЕНО `ServersModule.tsx` — монолитный файл на 6079 строк

**Файл:** `client/src/components/ServersModule.tsx`

Один файл содержит: список серверов, карточки, детали сервера, графики, триггеры, docker-вкладку, процессы, файловый менеджер, логи, cron, сетевые соединения, управление агентом. Это серьёзно затрудняет поддержку, поиск багов, code review.

---

### 27. ✅ ИСПРАВЛЕНО `useWebSocket.ts`: `WebSocketMessage.type` — неполный union

**Файл:** `client/src/hooks/useWebSocket.ts`, строка 4

```typescript
type: "metrics" | "server_status" | "trigger_alert" | "command_completed" | "log_update";
```

Сервер фактически отправляет: `command_result`, `terminal_output`, `log_stream`, `server_offline`, `trigger_alert`, `server_status`, `metrics` и другие. Тип `command_completed` вообще не отправляется сервером (отправляется `command_result`). TypeScript не защищает от необработанных типов сообщений.

---

### 28. ✅ ИСПРАВЛЕНО Нет подтверждения о завершении команды на стороне клиента

**Файл:** `client/src/hooks/useWebSocket.ts`

Хук возвращает только последнее сообщение (`lastMessage`), а не очередь. При быстром получении нескольких `command_result` в одном цикле React могут обработаться только последнее. Нет механизма для гарантированной доставки всех результатов к нужным компонентам.

---

### 29. ✅ ИСПРАВЛЕНО `queryClient.staleTime: Infinity` — данные никогда не обновляются автоматически

**Файл:** `client/src/lib/queryClient.ts`

```typescript
staleTime: Infinity,
```

Все React Query запросы кешируются бесконечно. Данные не перезапрашиваются при возврате на вкладку, переключении маршрута или повторном фокусе окна. Реальные данные (статус серверов, метрики, алерты) будут показываться в устаревшем состоянии, если не произошла явная инвалидация. Для большинства сущностей (триггеры, группы, теги) это означает что после изменений из другого браузера/сессии — данные не обновятся без ручного рефреша страницы.

---

## ЛОГИЧЕСКИЕ БАГИ

### 30. ✅ ИСПРАВЛЕНО Cooldown в `MonitoringService.evaluateTriggers` захардкожен, не использует константу

**Файл:** `server/services/MonitoringService.ts`, строка ~219

```typescript
const cooldownMs = 5 * 60 * 1000; // hardcoded
```

В `routes.ts` cooldown задаётся через `COOLDOWN_DURATION` (тоже 5 минут, но константой). Если значение когда-либо изменится в routes.ts, MonitoringService останется с устаревшим значением.

---

### 31. ✅ ИСПРАВЛЕНО `checkDockerContainerStatus` — некорректный fallback

**Файл:** `server/services/MonitoringService.ts`, строки 142–158

Если контейнер не найден в `processMetrics`, функция возвращает `metric.dockerContainersRunning > 0 ? 1 : 0`. Это "есть ли хоть один запущенный контейнер вообще" — не "запущен ли конкретный контейнер с данным ID". Триггер для конкретного контейнера может сработать или не сработать из-за статуса совершенно других контейнеров.

---

### 32. ✅ ИСПРАВЛЕНО `isWithinSchedule` возвращает `true` при ошибке парсинга

**Файл:** `server/services/MonitoringService.ts`, строка ~64

```typescript
} catch (error) {
  return true; // fail-open
}
```

Повреждённые данные расписания в БД (неверный JSON) приведут к тому, что триггер будет срабатывать всегда, игнорируя намерение пользователя ограничить время срабатывания.

---

### 33. ✅ ИСПРАВЛЕНО `evaluateTriggersAsync`: очередь не очищается при отмене

**Файл:** `server/routes.ts`, строки ~459–485

`evaluationQueues` — Map из `Promise`-цепочек. При удалении сервера из системы уже поставленные в очередь evaluations продолжат выполняться. Нет механизма отмены. Если сервер удалён и тут же пересоздан с тем же ID, могут сработать старые evaluations.

---

### 34. ✅ ИСПРАВЛЕНО При replaying очереди метрик неверная обработка частичной удачи

**Файл:** `monitoring_agent.py`, строки ~3854–3857

```python
elif sent_count > 0:
    queue.clear()
    for entry in queued_metrics[sent_count:]:
        queue.add(entry["metrics"])
```

`queue.clear()` очищает всю очередь (включая элементы которые только что добавляются обратно). Если между `clear()` и циклом `add()` агент прервётся, несоотправленные метрики потеряются. Нужна атомарная замена.

---

### 35. ✅ ИСПРАВЛЕНО `MetricsQueue.add()` не проверяет лимит при replay

**Файл:** `monitoring_agent.py`, функция `send_metrics`

При первоначальной постановке в очередь проверяется `queue.size() < 1000`. При replay несохранённых метрик (строка ~3856) `queue.add()` вызывается без проверки лимита — очередь может превысить 1000 записей.

---

### 36. ✅ ИСПРАВЛЕНО Проверка состояния online/offline не учитывает интервал метрик

**Файл:** `server/background-jobs.ts`, строка 10

```typescript
const OFFLINE_TIMEOUT = 5 * 60 * 1000; // 5 минут
```

Интервал метрик у агента настраивается (`metricsInterval`), может быть 300 секунд (5 минут). При таком интервале одна пропущенная метрика немедленно переведёт сервер в offline. Таймаут должен быть `max(OFFLINE_TIMEOUT, metricsInterval * N)`.

---

### 37. ✅ ИСПРАВЛЕНО `ReminderService.calculateNextTrigger` бросает исключение на неизвестном `repeat`

**Файл:** `server/services/ReminderService.ts`

```typescript
default:
  throw new Error(`Unknown repeat type: ${reminder.repeat}`);
```

Если в БД оказалось неожиданное значение `repeat` (например, из-за прямого редактирования или будущей миграции), весь `processReminder` упадёт. Исключение поглощается внешним `try/catch`, но reminder не дезактивируется и не переносится — он просто молча пропустит срабатывание. В следующий вызов шедулера ситуация повторится бесконечно.

---

### 38. ✅ ИСПРАВЛЕНО Cron ID на агенте — порядковый индекс, не стабильный идентификатор

**Файл:** `monitoring_agent.py`, `handle_cron_list`

```python
"id": f"cron-{job_count}",
```

ID cron-задания — просто порядковый номер при листинге (`cron-0`, `cron-1`, ...). Если между `list` и `delete`/`edit` crontab изменяется извне (другой пользователь, другой процесс), индексы сдвинутся — будет удалена или отредактирована не та задача.

---

### 39. ✅ ИСПРАВЛЕНО `DashboardModule`: N параллельных PATCH-запросов при каждом изменении раскладки

**Файл:** `client/src/components/DashboardModule.tsx`

```typescript
Promise.all(layouts.map(...apiRequest("PATCH", ...)))
```

При каждом перетаскивании или ресайзе виджета создаётся по одному PATCH-запросу на **каждый виджет** в раскладке одновременно. При 10 виджетах — 10 параллельных запросов после каждого drag-end. Нет батчинга в один запрос с массивом.

---

### 40. ✅ ИСПРАВЛЕНО `BackupService`: вывод скрипта парсится как пути к артефактам

**Файл:** `server/services/BackupService.ts`

Артефакты резервной копии извлекаются из stdout скрипта построчно — каждая строка stdout считается путём к файлу. Если скрипт резервного копирования выводит прогресс-бар, диагностические сообщения или предупреждения — они становятся фиктивными "путями к артефактам" в базе данных.

---

## МЕЛКИЕ БАГИ И НЕДОРАБОТКИ

### 41. ✅ ИСПРАВЛЕНО `useWebSocket.ts`: reconnect delay рассчитывается до инкремента счётчика

**Файл:** `client/src/hooks/useWebSocket.ts`, строки 82–84

```typescript
const delay = getReconnectDelay(); // использует текущее значение
reconnectAttempts.current++;       // инкрементируется ПОСЛЕ
```

Первый реконнект использует попытку 0 (`pow(2,0) = 1s` base), второй — попытку 1 (2s base) и т.д. Фактически задержка правильная, но логически читается как "задержка для попытки N использует N-1". Незначительно, но сбивает с толку.

---

### 42. ✅ ИСПРАВЛЕНО `reconnectAttempts` никогда не сбрасывается если уже есть активное соединение

**Файл:** `client/src/hooks/useWebSocket.ts`

Если `enabled` изменился с `false` на `true`, effect перезапускается с нуля. Но `reconnectAttempts.current` не сбрасывается в самом начале `useEffect` — при повторном включении первый реконнект уже может стартовать с ненулевым счётчиком если компонент ранее переподключался.

---

### 43. ✅ ИСПРАВЛЕНО `background-jobs.ts`: функции запускаются без `await` при старте

**Файл:** `server/background-jobs.ts`, строки 242–244

```typescript
checkOfflineServers();      // не await
cleanupOldMetrics();        // не await
cleanupOldRecords();        // не await
```

Ошибки при старте системы будут проглочены (Promise rejected без catch). Логируется только через внутренний `try/catch` каждой функции, но если та выбросит синхронное исключение — оно потеряется.

---

### 44. ✅ ИСПРАВЛЕНО Backup job логирует успех до реальной проверки артефактов

**Файл:** `server/background-jobs.ts`, строка ~125

Telegram-уведомление об успешном бэкапе отправляется без проверки что артефакты реально существуют на диске. `result.artifacts` — просто строки из `backupService`, не верифицированные пути.

---

### 45. ✅ ИСПРАВЛЕНО `MonitoringService.evaluateTriggers` не обрабатывает snooze

**Файл:** `server/services/MonitoringService.ts`

В `evaluateTriggersInternal` (routes.ts) есть проверка:
```typescript
if (trigger.snoozedUntil && new Date(trigger.snoozedUntil).getTime() > now) {
  triggerConditionMet.delete(trigger.id);
  continue;
}
```

В `MonitoringService.evaluateTriggers` этой проверки нет. Если бы метод использовался, сноузнутые триггеры продолжали бы срабатывать.

---

### 46. ✅ ИСПРАВЛЕНО `getReconnectDelay` в `useWebSocket.ts`: jitter некорректно ограничен

**Файл:** `client/src/hooks/useWebSocket.ts`, строки 41–44

```typescript
const baseDelay = Math.min(1000 * Math.pow(2, reconnectAttempts.current), maxReconnectDelay);
const jitter = baseDelay * (0.5 + Math.random()); // 50–150% от base
return Math.floor(Math.min(jitter, maxReconnectDelay));
```

Когда `baseDelay = 10000` (max), `jitter` может быть от 5000 до 15000, но обрезается до 10000. Это означает что при достижении максимума нижняя граница jitter (5000ms) никогда не "случится" — реальный диапазон становится [10000, 10000]. Jitter теряет смысл на максимальной задержке.

---

### 47. ✅ ИСПРАВЛЕНО Нет явной валидации метрик при приёме через HTTP fallback

**Файл:** `server/routes.ts`

При приёме метрик через WebSocket и HTTP (`/api/metrics`) агентские данные трансформируются функцией `transformAgentMetrics`, но валидация Zod применяется только частично. Поле `loadAverage` в schema — `text`, агент может отправить массив или число. Нет жёсткой проверки типов входных данных.

---

### 48. ✅ ИСПРАВЛЕНО Метод `handle_backup_status` отвечает на `backup.list` через `backup.status`

**Файл:** `monitoring_agent.py`

В `ALLOWED_COMMANDS` зарегистрировано `backup.list`. Маршрут в `routes.ts` отправляет команду `backup.status`. В агенте есть `handle_backup_list` и `handle_backup_status` как отдельные методы. Необходимо убедиться что routes.ts использует именно `backup.list`, а не `backup.status` — иначе возвращаются разные данные.

---

### 49. ✅ ИСПРАВЛЕНО `audit.ts` middleware: тело запроса сохраняется в `audit_logs.changes` без ограничений

**Файл:** `server/middleware/audit.ts`

`req.body` целиком (включая загружаемые файлы, большие JSON) сохраняется в колонку `changes` текстового типа без проверки размера. Загрузка большого файла через форму может записать мегабайты бинарных данных в таблицу аудита.

---

### 50. ✅ ИСПРАВЛЕНО `generateSessionId` в `auth.ts` использует `Math.random()`

**Файл:** `server/auth.ts`

```typescript
// использует Math.random() вместо crypto.randomUUID() / crypto.randomBytes()
```

`Math.random()` не является криптографически стойким генератором. Идентификаторы сессий предсказуемы. Следует использовать `crypto.randomUUID()` или `crypto.randomBytes(32).toString('hex')`.

---

### 51. ✅ ИСПРАВЛЕНО `crypto.ts`: статическая соль `"salt"` в `scryptSync`

**Файл:** `server/crypto.ts`

```typescript
crypto.scryptSync(key, "salt", 32)
```

Жёстко прошитая соль `"salt"` устраняет цель использования scrypt — защиту от атак по словарю и rainbow tables. Соль должна быть случайной и уникальной для каждого значения.

---

### 52. ✅ ИСПРАВЛЕНО Пароли сайтов (`sites`) хранятся в открытом виде

**Файл:** `server/storage.ts`, `shared/schema.ts`

В `MemStorage.createSite` пароль сохраняется как есть:
```typescript
password: insertSite.password || "",
```

Функция `encryptPassword` из `server/crypto.ts` существует, но к паролям записей `sites` **не применяется**. В отличие от паролей категорий (`categories`, `siteCategories`, `fileCategories`), которые хешируются через bcrypt в `routes.ts` перед сохранением, пароли от конкретных сайтов/аккаунтов хранятся plaintext. Если у злоумышленника есть доступ к БД — все сохранённые пароли компрометируются мгновенно.

---

### 53. ✅ ИСПРАВЛЕНО `ScriptsModule.tsx`: команда `curl | bash` показывается без предупреждения

**Файл:** `client/src/components/ScriptsModule.tsx`

```typescript
curl ${window.location.origin}/api/scripts/${script.id}.sh | bash
```

Команда pipe-to-bash формируется и отображается в интерфейсе без каких-либо предупреждений. Пользователь может скопировать и выполнить её не задумываясь. Минимум нужен дисклеймер об опасности выполнения скриптов из сети.

---

## СВОДНАЯ ТАБЛИЦА

| # | Статус | Проблема | Файл(ы) | Серьёзность |
|---|--------|----------|---------|-------------|
| 1 | ✅ | Docker-триггеры никогда не срабатывают | routes.ts | 🔴 Критично |
| 2 | ✅ | Duration: минуты vs секунды в двух реализациях | routes.ts, MonitoringService.ts | 🔴 Критично |
| 3 | ✅ | Оператор `"="` vs `"=="` в двух реализациях | routes.ts, MonitoringService.ts | 🔴 Критично |
| 4 | ✅ | `MonitoringService.evaluateTriggers` — мёртвый код с расходящейся логикой | MonitoringService.ts | 🔴 Критично |
| 5 | ✅ | `logs_stream_output` vs `log_stream`: стриминг логов не работает | agent.py, websocket.ts | 🔴 Критично |
| 6 | ✅ | `terminal_exit` не обрабатывается сервером | websocket.ts | 🟠 Серьёзно |
| 7 | ✅ | Потеря состояния триггеров при рестарте (recovery не отправляется) | routes.ts | 🟠 Серьёзно |
| 8 | ✅ | `triggerConditionMet` не стартует если cooldown не прошёл | routes.ts | 🟠 Серьёзно |
| 9 | ✅ | Результат команды теряется при disconnect браузера | routes.ts | 🟠 Серьёзно |
| 10 | ✅ | Нет таймаута на `command_result` | websocket.ts, useWebSocket.ts | 🟠 Серьёзно |
| 11 | ✅ | URL через `.replace('/api/metrics', '')` — хрупко | agent.py | 🟠 Серьёзно |
| 12 | ✅ | SSL verify=False жёстко прошит | agent.py | 🟠 Серьёзно |
| 13 | ✅ | API-ключ в URL WebSocket | agent.py | 🟠 Серьёзно |
| 14 | ✅ | Reminder: triggerDate обновляется до подтверждения Telegram | ReminderService.ts | 🟠 Серьёзно |
| 15 | ✅ | aggregated_metrics: нет UNIQUE-ограничения — дубликаты при рестарте | MetricsAggregationService.ts, schema.ts | 🟠 Серьёзно |
| 16 | ✅ | 720+ DB-запросов на сервер при старте агрегации | MetricsAggregationService.ts | 🟠 Серьёзно |
| 17 | ✅ | `handle_service_*`: имя сервиса не валидируется форматом | agent.py | 🟡 Среднее |
| 18 | ✅ | `send_update_result` без timeout | agent.py | 🟡 Среднее |
| 19 | ✅ | `schedule_update_check` не перезапускается при сбое | agent.py | 🟡 Среднее |
| 20 | ✅ | `completedCommands` удаляет не самые старые записи | websocket.ts | 🟡 Среднее |
| 21 | ✅ | Нет whitelist для `service/:action` и `system/:action` | routes.ts | 🟡 Среднее |
| 22 | ✅ | PID не валидируется, может быть NaN | routes.ts | 🟡 Среднее |
| 23 | ✅ | Дублирование логики триггеров | routes.ts, MonitoringService.ts | 🟡 Среднее |
| 24 | ✅ | Вся логика триггеров в routes.ts, нетестируемо | routes.ts → TriggerEvaluationService.ts | 🟡 Среднее |
| 25 | ~️ | In-memory Maps без персистентности (критичные Maps rebuilt из DB — см. #7) | routes.ts, websocket.ts | 🟡 Среднее |
| 26 | ✅ | ServersModule.tsx — 6079 строк → компоненты вынесены в server-detail/ | ServersModule.tsx | 🟡 Среднее |
| 27 | ✅ | `WebSocketMessage.type` неполный union | useWebSocket.ts | 🟡 Среднее |
| 28 | ✅ | `lastMessage` не очередь — быстрые сообщения могут теряться | useWebSocket.ts | 🟡 Среднее |
| 29 | ✅ | `staleTime: Infinity` — данные никогда не обновляются автоматически | queryClient.ts | 🟡 Среднее |
| 30 | ✅ | Cooldown захардкожен в MonitoringService | MonitoringService.ts | 🟢 Малое |
| 31 | ✅ | `checkDockerContainerStatus` некорректный fallback | MonitoringService.ts | 🟡 Среднее |
| 32 | ✅ | `isWithinSchedule` fail-open при ошибке | MonitoringService.ts | 🟡 Среднее |
| 33 | ✅ | evaluationQueues не отменяются при удалении сервера | routes.ts | 🟡 Среднее |
| 34 | ✅ | Неатомарный replay очереди метрик | agent.py | 🟢 Малое |
| 35 | ✅ | Лимит очереди не проверяется при replay | agent.py | 🟢 Малое |
| 36 | ✅ | OFFLINE_TIMEOUT не учитывает metricsInterval агента | background-jobs.ts | 🟡 Среднее |
| 37 | ✅ | `calculateNextTrigger` бросает на неизвестном repeat — reminder навсегда замолкает | ReminderService.ts | 🟡 Среднее |
| 38 | ✅ | Cron ID — порядковый индекс, удаление может попасть на другую задачу | agent.py | 🟠 Серьёзно |
| 39 | ✅ | Dashboard: N PATCH-запросов на каждый drag/resize виджета | DashboardModule.tsx | 🟢 Малое |
| 40 | ✅ | BackupService парсит весь stdout как пути к артефактам | BackupService.ts | 🟡 Среднее |
| 41 | ✅ | Reconnect delay: счётчик инкрементируется после вычисления | useWebSocket.ts | 🟢 Малое |
| 42 | ✅ | `reconnectAttempts` не сбрасывается при повторном enable | useWebSocket.ts | 🟢 Малое |
| 43 | ✅ | Startup-функции без await: ошибки проглатываются | background-jobs.ts | 🟢 Малое |
| 44 | ✅ | Backup успех логируется без проверки артефактов | background-jobs.ts | 🟢 Малое |
| 45 | ✅ | MonitoringService.evaluateTriggers не обрабатывает snooze | MonitoringService.ts | 🟢 Малое |
| 46 | ✅ | Jitter в useWebSocket теряет смысл на максимальной задержке | useWebSocket.ts | 🟢 Малое |
| 47 | ✅ | Нет строгой валидации входных метрик | routes.ts | 🟡 Среднее |
| 48 | ✅ | `backup.list` vs `backup.status` — несоответствие в routes | routes.ts, agent.py | 🟡 Среднее |
| 49 | ✅ | Тело запроса сохраняется в audit_logs без ограничения размера | middleware/audit.ts | 🟡 Среднее |
| 50 | ✅ | `generateSessionId` использует `Math.random()` | auth.ts | 🟡 Среднее |
| 51 | ✅ | `scryptSync` с захардкоженной солью `"salt"` | crypto.ts | 🟡 Среднее |
| 52 | ✅ | Пароли сайтов хранятся в открытом виде (encryptPassword не используется) | storage.ts, routes.ts | 🟠 Серьёзно |
| 53 | ✅ | `curl \| bash` без предупреждения пользователю | ScriptsModule.tsx | 🟢 Малое |
