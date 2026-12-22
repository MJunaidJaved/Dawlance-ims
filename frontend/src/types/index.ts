export interface User {
  id: string;
  full_name: string;
  username: string;
  role_id: string;
  role: string;
  permissions: string[];
  all_branches: boolean;
}

export interface AuthState {
  user: User | null;
  token: string | null;
  deviceId: string | null;
  branchId: string | null;
}

export interface ApiError {
  code: string;
  message: string;
  details?: unknown;
}

export interface PaginatedResponse<T> {
  data: T[];
  pagination: {
    page: number;
    pageSize: number;
    total: number;
  };
}
