export type AppType = "static" | "nextjs";

export interface EnvRecord {
  [key: string]: string;
}

/** Persisted record for a single managed application. */
export interface ManagedApp {
  id: string;
  name: string;
  domain: string;
  type: AppType;
  /** Port the app's own process/container listens on internally. */
  internalPort: number;
  /** Host-only port the panel allocated and mapped to internalPort. */
  hostPort: number;
  repoUrl?: string;
  composeServiceName: string;
  appDir: string;
  composeFilePath: string;
  envFilePath: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateAppInput {
  name: string;
  domain: string;
  type: AppType;
  internalPort: number;
  repoUrl?: string;
}

export interface ContainerSummaryView {
  id: string;
  name: string;
  image: string;
  status: string;
  state: string;
  ports: Array<{
    privatePort?: number;
    publicPort?: number;
    type?: string;
    ip?: string;
  }>;
  createdAt: string;
  managedAppId?: string;
}

export interface JwtPayload {
  sub: string;
  username: string;
}
