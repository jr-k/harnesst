import { api } from "@/lib/api/client";

export interface SudoStatus {
  /** False on Windows, or where sudo is not installed. */
  supported: boolean;
  saved: boolean;
  /** Commands use sudo with the saved password without asking. */
  autoApprove: boolean;
}

const SUDO_PATH = "/desktop/computer/sudo";

export async function getSudoStatus(): Promise<SudoStatus> {
  const { data } = await api.get<SudoStatus>(SUDO_PATH);
  return data;
}

/** Checked with sudo before it is saved. */
export async function saveSudoPassword(
  password: string,
  autoApprove?: boolean,
): Promise<SudoStatus> {
  const { data } = await api.put<SudoStatus>(`${SUDO_PATH}/password`, {
    password,
    autoApprove,
  });
  return data;
}

export async function forgetSudoPassword(): Promise<SudoStatus> {
  const { data } = await api.delete<SudoStatus>(`${SUDO_PATH}/password`);
  return data;
}

export async function setSudoAutoApprove(
  autoApprove: boolean,
): Promise<SudoStatus> {
  const { data } = await api.put<SudoStatus>(`${SUDO_PATH}/auto-approve`, {
    autoApprove,
  });
  return data;
}

/** For the next approved sudo command only; checked with sudo, never saved. */
export async function giveSudoPasswordOnce(password: string): Promise<void> {
  await api.post(`${SUDO_PATH}/once`, { password });
}
