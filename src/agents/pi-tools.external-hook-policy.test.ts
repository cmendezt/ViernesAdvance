import { describe, expect, it, vi, afterEach } from "vitest";

vi.mock("@mariozechner/pi-coding-agent", () => {
  const stubTool = (name: string) => ({ name });
  return {
    codingTools: [stubTool("read"), stubTool("write"), stubTool("edit"), stubTool("bash")],
    readTool: stubTool("read"),
    createReadTool: () => stubTool("read"),
    createWriteTool: () => stubTool("write"),
    createEditTool: () => stubTool("edit"),
  };
});

describe("createOpenClawCodingTools external hook policy", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("restricts tools for external hook sessions by default", async () => {
    const { createOpenClawCodingTools } = await import("./pi-tools.js");
    const tools = createOpenClawCodingTools({
      sessionKey: "hook:gmail:test",
    });
    const names = tools.map((tool) => tool.name);

    expect(names).toContain("web_search");
    expect(names).toContain("web_fetch");
    expect(names).toContain("session_status");

    expect(names).not.toContain("exec");
    expect(names).not.toContain("process");
    expect(names).not.toContain("write");
    expect(names).not.toContain("edit");
    expect(names).not.toContain("apply_patch");
    expect(names).not.toContain("message");
  });

  it("allows full tools for external hooks when explicitly opted in", async () => {
    vi.stubEnv("OPENCLAW_ALLOW_UNSAFE_HOOK_TOOLS", "1");
    const { createOpenClawCodingTools } = await import("./pi-tools.js");
    const tools = createOpenClawCodingTools({
      sessionKey: "hook:gmail:test",
    });
    const names = tools.map((tool) => tool.name);

    expect(names).toContain("exec");
    expect(names).toContain("read");
  });
});
