export const VERSION = 1;
export const ENTRY = "rex-agents.record";
export const CHILD_ENTRY = "rex-agents.child";
export const TURN_ENTRY = "rex-agents.turn";
export const IDLE_ENTRY = "rex-agents.idle";
export const BOOTSTRAP_ENV = "PI_REX_AGENT";
export const SELF_PROFILE = "self";

export type Identity = {
  childId: string;
  parentSessionId: string;
  childSessionId: string;
  token: string;
};
export type Placement = "float" | "tab" | "session";
export type Bootstrap = Identity & {
  placement?: Placement;
  name?: string;
  socketPath: string;
  systemPrompt: string;
  tools: string[];
};
export type Turn = {
  id: string;
  commandId: string;
  status:
    | "queued"
    | "running"
    | "completed"
    | "failed"
    | "cancelled"
    | "unknown";
  result?: string;
  error?: string;
  truncated?: boolean;
};
export type ChildState = Identity & {
  sessionFile: string;
  model: { provider: string; id: string };
  thinking?: string;
  tools: string[];
  turns: Turn[];
  busy: boolean;
};
export type ClientEvent =
  | { type: "state"; state: ChildState }
  | { type: "disconnected"; error: string };
export type Command = "prompt" | "steer" | "followUp" | "abort";
export interface ChildClient {
  readonly state: ChildState;
  command(
    method: Command,
    message: string | undefined,
    id: string,
  ): Promise<{ turnId?: string; accepted: boolean }>;
  status(): Promise<ChildState>;
  subscribe(listener: (event: ClientEvent) => void): () => void;
  close(): void;
}
export type Profile = {
  name: string;
  description: string;
  model: string;
  thinking?: string;
  tools: string[];
  systemPrompt: string;
  extensions: string[];
  skills: boolean;
};
export type Parent = { sessionId: string; blockId: string; server: string };
export type Pane = {
  placement?: Placement;
  sessionId: string;
  windowId: string;
  layerId: string;
  blockId: string;
  server: string;
  label: string;
};
export type PaneState = "alive" | "gone" | "unknown";
export interface Rex {
  launch(input: {
    parent: Parent;
    childId: string;
    placementId?: string;
    sessionName?: string;
    tabName?: string;
    label?: string;
    command: string[];
    cwd: string;
  }): Promise<Pane>;
  reconcile(
    parent: Parent,
    childId: string,
    label?: string,
    placement?: Placement,
  ): Promise<Pane | undefined>;
  inspect(pane: Pane): Promise<PaneState>;
  reveal(pane: Pane): Promise<void>;
  close(pane: Pane): Promise<void>;
  subscribe(parent: Parent, listener: () => void): () => void;
}
export type RecordState = {
  version: 1;
  identity: Identity;
  socketPath: string;
  parent: Parent;
  origin: string | null;
  placement?: Placement;
  name?: string;
  label?: string;
  profile: string;
  profileSnapshot?: Profile;
  cwd: string;
  model: string;
  thinking?: string;
  requestedThinking?: string;
  tools: string[];
  pane?: Pane;
  sessionFile?: string;
  status: "starting" | "ready" | "unknown" | "stopped" | "exited";
  events?: Array<{
    id: string;
    event: "exited";
    incarnation: string;
    uncertainCommands: string[];
    delivery?: "pending" | "delivered";
  }>;
  turns: Array<{
    commandId: string;
    turnId?: string;
    delivery?: "pending" | "delivered";
    method: "prompt" | "followUp";
  }>;
  error?: string;
};
