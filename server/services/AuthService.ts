import { hashPassword, comparePassword } from "../auth";
import type { IStorage } from "../storage";
import type { User, InsertUser } from "@shared/schema";

export class AuthService {
  constructor(private storage: IStorage) {}

  async ensureDefaultAdmin(masterPassword: string): Promise<void> {
    const hashedPassword = await hashPassword(masterPassword);
    await this.storage.ensureDefaultAdmin(hashedPassword);
  }

  async login(password: string): Promise<User | null> {
    const adminUser = await this.storage.getUserByUsername("admin");
    if (!adminUser) {
      return null;
    }

    const isValidPassword = await comparePassword(password, adminUser.password);
    if (!isValidPassword) {
      return null;
    }

    return adminUser;
  }

  async createUser(insertUser: InsertUser): Promise<User> {
    const hashedPassword = await hashPassword(insertUser.password);
    return this.storage.createUser({
      ...insertUser,
      password: hashedPassword,
    });
  }
}
