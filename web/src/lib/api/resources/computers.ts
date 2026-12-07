import { api } from "@/lib/api/client";
import { type SudoApi, type SudoStatus, sudoApi } from "./desktop";

/** A computer connected to this server from the desktop app. */
export interface Computer {
  id: string;
  name: string;
  platform: string;
  online: boolean;
  /** Reported by the computer while it is online. */
  sudo: SudoStatus | null;
  lastSeenAt: string | null;
  createdAt: string;
}

export async function listComputers(): Promise<Computer[]> {
  const { data } = await api.get<Computer[]>("/computers/");
  return data;
}

export async function removeComputer(computerId: string): Promise<void> {
  await api.delete(`/computers/${computerId}`);
}

export function computerSudoApi(computerId: string): SudoApi {
  return sudoApi(`/computers/${computerId}/sudo`);
}

/** The MCP server name a computer's tools carry in runs
 * (`backend/app/computers/runtime.py`). */
export function computerServerName(computer: Pick<Computer, "name">): string {
  return `Computer ${computer.name}`;
}
