---
name: ServersModule decomposition
description: Three standalone components extracted from ServersModule.tsx into client/src/components/server-detail/.
---

Three components extracted from the 6079-line `ServersModule.tsx`:

- `GroupDialog` → `client/src/components/server-detail/GroupDialog.tsx` (~158 lines)
- `ApplyTriggersDialog` → `client/src/components/server-detail/ApplyTriggersDialog.tsx` (~108 lines)
- `ServerCard` → `client/src/components/server-detail/ServerCard.tsx` (~125 lines)

**Why:** File was 6079 lines, making code review and maintenance very difficult.

**How to apply:** ServersModule.tsx imports all three as default exports from `./server-detail/<Name>`. Unused imports (`memo`, `useForm`, `zodResolver`, `insertServerGroupSchema`, Form UI components) were removed from ServersModule.tsx after extraction.

**Remaining:** `ServerDetailModal` is still ~5100 lines inside ServersModule.tsx. Full tab-by-tab decomposition requires careful props extraction (many shared state hooks) and is a future task.
