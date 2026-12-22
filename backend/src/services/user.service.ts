import type { UserRepository } from '../repositories/user.repository.js';
import type { RoleRepository } from '../repositories/role.repository.js';
import type { PasswordHasher } from '../utils/password.js';
import type { IdGenerator } from '../utils/id.js';
import type { Clock } from '../utils/dates.js';
import { NotFoundError, ConflictError } from '../utils/AppError.js';

interface CreateUserInput {
  readonly fullName: string;
  readonly username: string;
  readonly password: string;
  readonly phone?: string | undefined;
  readonly roleId: string;
  readonly allBranches?: boolean | undefined;
  readonly branchIds?: readonly string[] | undefined;
}

export class UserService {
  constructor(
    private readonly repo: UserRepository,
    private readonly roleRepo: RoleRepository,
    private readonly hasher: PasswordHasher,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  create(input: CreateUserInput): { id: string } {
    const existing = this.repo.findByUsername(input.username);
    if (existing) {
      throw new ConflictError('USERNAME_TAKEN', `Username "${input.username}" is already taken`);
    }

    const role = this.roleRepo.findById(input.roleId);
    if (!role) throw new NotFoundError('Role', input.roleId);

    const now = this.clock.nowIso();
    const id = this.ids.next();
    this.repo.insert({
      id,
      full_name: input.fullName,
      username: input.username,
      password_hash: this.hasher.hash(input.password),
      phone: input.phone ?? null,
      role_id: input.roleId,
      all_branches: input.allBranches ? 1 : 0,
      is_active: 1,
      created_at: now,
      updated_at: now,
      deleted_at: null,
    });

    if (input.branchIds) {
      for (const bid of input.branchIds) {
        this.repo.insertBranch(id, bid);
      }
    }

    return { id };
  }

  findAll() {
    return this.repo.findAll();
  }

  findById(id: string) {
    const user = this.repo.findActiveById(id);
    if (!user) throw new NotFoundError('User', id);
    return user;
  }
}
