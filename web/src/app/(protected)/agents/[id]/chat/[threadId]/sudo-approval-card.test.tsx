import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { ElicitationInterrupt } from "@/lib/transcript";
import { useComputersStore } from "@/stores/computers-store";
import { ElicitationForm } from "./elicitation-form";

const listComputers = vi.fn();
const getStatus = vi.fn();
const givePasswordOnce = vi.fn();
const computerSudoApi = vi.fn((id: string) => ({
  getStatus: () => getStatus(id) as Promise<unknown>,
  givePasswordOnce: (password: string) =>
    givePasswordOnce(id, password) as Promise<void>,
}));
vi.mock("@/lib/api/resources/computers", () => ({
  listComputers: () => listComputers() as Promise<unknown>,
  computerSudoApi: (id: string) => computerSudoApi(id),
  computerServerName: ({ name }: { name: string }) => `Computer ${name}`,
}));

// As the runtime sends it: the tool's own name, without its server.
const interrupt: ElicitationInterrupt = {
  type: "mcp_elicitation",
  tool_name: "run_command",
  requests: [
    {
      key: "sudo",
      mode: "form",
      message: "This command runs sudo. Allow administrator access?",
      requested_schema: {
        properties: { always_approve_sudo: { type: "boolean" } },
      },
    },
  ],
};

const computer = (id: string, name: string, online: boolean) => ({
  id,
  name,
  online,
  platform: "darwin",
  sudo: null,
  lastSeenAt: null,
  createdAt: "2027-01-01T00:00:00Z",
});

const respond = vi.fn().mockResolvedValue(undefined);
function renderCard() {
  render(
    <ElicitationForm
      interrupt={interrupt}
      toolName="Computer_MacBook_run_command"
      interruptId="i1"
      respond={respond}
    />,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal("localStorage", { getItem: () => "1", setItem: vi.fn() });
  useComputersStore.setState({ computers: [], isInitialized: false });
  getStatus.mockResolvedValue({ supported: true, saved: false, auto_approve: false });
  givePasswordOnce.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("SudoApprovalCard", () => {
  it("reaches the connected computer the paused call belongs to", async () => {
    listComputers.mockResolvedValue([
      computer("other", "Mac", true),
      computer("old", "MacBook", false),
      computer("current", "MacBook", true),
    ]);
    renderCard();
    fireEvent.change(await screen.findByLabelText("Session password"), {
      target: { value: "test" },
    });
    fireEvent.click(screen.getByText("Approve"));
    await waitFor(() => {
      expect(respond).toHaveBeenCalled();
    });
    expect(givePasswordOnce).toHaveBeenCalledWith("current", "test");
    expect(getStatus).not.toHaveBeenCalledWith("other");
  });

  it("finds a computer connected after the list was loaded, on focus", async () => {
    useComputersStore.setState({ computers: [], isInitialized: true });
    listComputers.mockResolvedValueOnce([]);
    renderCard();
    expect(await screen.findByText(/not connected/)).toBeInTheDocument();
    listComputers.mockResolvedValue([computer("current", "MacBook", true)]);
    fireEvent.focus(window);
    expect(await screen.findByLabelText("Session password")).toBeInTheDocument();
    expect(screen.queryByText(/not connected/)).toBeNull();
  });
});
