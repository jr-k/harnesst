import { api } from "@/lib/api/client";

export interface SudoStatus {
  /** False on Windows, or where sudo is not installed. */
  supported: boolean;
  saved: boolean;
  /** Commands use sudo with the saved password without asking. */
  autoApprove: boolean;
}

/** The sudo settings of one computer: the desktop app's own, or a
 * computer connected to this server (`computers.ts`), which keeps them. */
export interface SudoApi {
  getStatus(): Promise<SudoStatus>;
  /** Checked with sudo before it is saved. */
  savePassword(password: string, autoApprove?: boolean): Promise<SudoStatus>;
  forgetPassword(): Promise<SudoStatus>;
  setAutoApprove(autoApprove: boolean): Promise<SudoStatus>;
  /** For the next approved sudo command only; checked with sudo, never saved. */
  givePasswordOnce(password: string): Promise<void>;
}

export function sudoApi(path: string): SudoApi {
  return {
    async getStatus() {
      const { data } = await api.get<SudoStatus>(path);
      return data;
    },
    async savePassword(password, autoApprove) {
      const { data } = await api.put<SudoStatus>(`${path}/password`, {
        password,
        autoApprove,
      });
      return data;
    },
    async forgetPassword() {
      const { data } = await api.delete<SudoStatus>(`${path}/password`);
      return data;
    },
    async setAutoApprove(autoApprove) {
      const { data } = await api.put<SudoStatus>(`${path}/auto-approve`, {
        autoApprove,
      });
      return data;
    },
    async givePasswordOnce(password) {
      await api.post(`${path}/once`, { password });
    },
  };
}

export const desktopSudoApi = sudoApi("/desktop/computer/sudo");
