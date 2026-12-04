import { expect, open, test } from "nsh/test";
import type { Stack, StackFormData, StackLibrarySkill } from "../../src/projects/host";
import { defaults } from "../../src/theme";

const duplicate = { name: "Duplicate member", source: "owner/repo", note: "" };
const stack: Stack = {
  id: "draft-stack", name: "Original stack", author: "", description: "",
  tags: [], recommended_agents: [], verified: false, source: "Local",
  skills: [duplicate, { ...duplicate }, { name: "Other member", source: "owner/other", note: "" }],
};

type Edit = StackFormData & { previous: Stack; remove_indices: number[] };

async function openEditor() {
  const edits: Edit[] = [];
  const app = await open("./StackShortcutHarness.tsx", {
    width: 1200,
    height: 850,
    platform: "macos",
    host: {
      handlers: {
        "unoskills.command": (payload: unknown) => {
          const { command, input } = payload as { command: string; input: Edit };
          switch (command) {
            case "settings.get":
              return { ok: true, value: { ...defaults, language: "en" } };
            case "update.check":
              return { ok: true, value: { available: null } };
            case "home.summary":
              return { ok: true, value: {
                skill_count: 0, deployed_count: 0, agent_count: 0, enabled_agent_count: 0, project_count: 0, adoptable_count: 0,
                projects: [], recent: [],
              } };
            case "stack.list":
              return { ok: true, value: { local: [stack], featured: [] } };
            case "stack.members":
              return { ok: true, value: stack.skills.map((member) => ({ member, installed: null, source_conflict: false })) };
            case "stack.community":
            case "stack.library":
            case "home.market":
              return { ok: true, value: [] };
            case "stack.edit":
              edits.push(input);
              return { ok: true, value: { ...stack, name: input.name } };
            default:
              return { ok: false, code: "UNKNOWN", message: command };
          }
        },
      },
    },
  });

  await app.press("label:Stacks");
  await app.waitFor("text:Duplicate member");
  expect(app.count("text:Duplicate member")).toBe(2);
  await app.press("label:Stack actions");
  await app.press("label:Edit stack");
  await app.waitFor("label:Stack Name");
  await app.clear("label:Stack Name");
  await app.type("label:Stack Name", "Edited stack");
  await app.submit("label:Stack Name");
  await app.press("label:Remove Duplicate member >> nth=1");
  expect(app.enabled("label:Save to My Stacks")).toBe(true);
  await app.press("label:Home");
  await app.waitFor("text:Add your first skill");
  return { app, edits };
}

test("only the visible stack editor handles save and retains duplicate member indices", async () => {
  const { app, edits } = await openEditor();
  await app.keyboard.press("mod+s");
  expect(edits).toHaveLength(0);
  await app.waitFor("text:save");
  expect(app.shows("text:Add your first skill")).toBe(true);

  await app.press("label:Stacks");
  expect(app.value("label:Stack Name")).toBe("Edited stack");
  await app.keyboard.press("mod+s");
  await app.waitUntil(() => edits.length === 1);
  expect(edits[0].name).toBe("Edited stack");
  expect(edits[0].previous.skills).toEqual(stack.skills);
  expect(edits[0].remove_indices).toEqual([1]);
  await app.waitFor("label:Stack Name", { state: "gone" });
});

test("only the visible stack editor handles Escape and a hidden draft survives", async () => {
  const { app, edits } = await openEditor();
  await app.keyboard.press("escape");
  expect(app.shows("text:Add your first skill")).toBe(true);
  await app.waitFor("text:cancel");
  expect(edits).toHaveLength(0);

  await app.press("label:Stacks");
  expect(app.value("label:Stack Name")).toBe("Edited stack");
  await app.keyboard.press("escape");
  await app.waitFor("label:Stack Name", { state: "gone" });
  await app.waitFor("label:Stack actions");
  expect(edits).toHaveLength(0);
});

test("a returning stack draft refreshes the library and keeps selected skills through searches", async () => {
  const writer: StackLibrarySkill = {
    id: "writer", slug: "writer", name: "Writer", kind: "git", tags: ["docs"], description: null, existing_indices: [],
  };
  const review: StackLibrarySkill = {
    ...writer, id: "review", slug: "review", name: "Review", kind: "local", tags: ["copyediting"],
  };
  let library = [writer];
  const saves: StackFormData[] = [];
  const app = await open("./StackShortcutHarness.tsx", {
    width: 960, height: 600, platform: "linux", colorScheme: "dark",
    host: { handlers: {
      "unoskills.command": (payload: unknown) => {
        const { command, input } = payload as { command: string; input: StackFormData };
        const ok = (value: unknown) => ({ ok: true, value });
        switch (command) {
          case "settings.get": return ok({ ...defaults, language: "en" });
          case "update.check": return ok({ available: null });
          case "home.summary": return ok({ skill_count: 0, deployed_count: 0, agent_count: 0,
            enabled_agent_count: 0, project_count: 0, adoptable_count: 0, projects: [], recent: [] });
          case "stack.list": return ok({ featured: [], local: [] });
          case "stack.library": return ok(library);
          case "stack.community":
          case "home.market": return ok([]);
          case "stack.create":
            saves.push(input);
            return ok({ ...stack, name: input.name });
          default: return { ok: false, code: "UNKNOWN", message: command };
        }
      },
    } },
  });
  await app.press("label:Stacks");
  await app.press("label:Create Your First Stack");
  await app.type("label:Stack Name", "Writing draft");
  await app.press("label:More information");
  await app.type("label:Author (GitHub handle)", "writer-fixture");
  await app.press("label:Hide details");
  await app.press("label:Writer");
  await app.type("label:Search skills", "copyediting");
  await app.waitFor("text:0 of 1");
  expect(app.shows("label:Remove Writer")).toBe(true);
  expect(app.enabled("label:Save to My Stacks")).toBe(true);

  await app.press("label:Home");
  library = [writer, review];
  await app.press("label:Stacks");
  await app.waitFor("label:Review");
  expect(app.value("label:Stack Name")).toBe("Writing draft");
  expect(app.value("label:Search skills")).toBe("copyediting");
  expect(app.shows("label:Remove Writer")).toBe(true);
  await app.press("label:All sources");
  await app.press("role:option[Git]");
  await app.waitFor("text:0 of 2");
  expect(app.shows("label:Remove Writer")).toBe(true);
  await app.press("label:All sources");
  await app.press("role:option[Local]");
  await app.waitFor("label:Review");
  await app.press("label:Review");

  await app.setViewport(640, 600);
  await app.waitFor("label:Hide selection");
  await app.press("label:Hide selection");
  expect(app.shows("label:Remove Writer")).toBe(false);
  expect(app.shows("label:Save to My Stacks")).toBe(true);
  await app.press("label:Show selection");

  library = [review];
  await app.press("label:Refresh");
  await app.waitFor("text:Removed from library");
  expect(app.enabled("label:Save to My Stacks")).toBe(false);
  await app.press("label:Remove Writer");
  await app.press("label:Save to My Stacks");
  expect(saves.map(({ name, author, skill_ids }) => ({ name, author, skill_ids })))
    .toEqual([{ name: "Writing draft", author: "writer-fixture", skill_ids: ["review"] }]);
});

test("copying a stack with local skills warns before exporting the manifest", async () => {
  const calls: string[] = [];
  const app = await open("./StackShortcutHarness.tsx", {
    width: 960, height: 600, platform: "linux",
    host: { handlers: {
      "unoskills.command": (payload: unknown) => {
        const { command } = payload as { command: string };
        calls.push(command);
        const ok = (value: unknown) => ({ ok: true, value });
        switch (command) {
          case "settings.get": return ok({ ...defaults, language: "en" });
          case "update.check": return ok({ available: null });
          case "home.summary": return ok({ skill_count: 0, deployed_count: 0, agent_count: 0,
            enabled_agent_count: 0, project_count: 0, adoptable_count: 0, projects: [], recent: [] });
          case "stack.list": return ok({ featured: [], local: [stack] });
          case "stack.community":
          case "stack.members":
          case "home.market": return ok([]);
          case "stack.local_sources": return ok(["Local writer"]);
          case "stack.export": return ok("[stack]");
          default: return { ok: false, code: "UNKNOWN", message: command };
        }
      },
    } },
  });
  await app.press("label:Stacks");
  let message: string | null | undefined;
  app.onDialog((dialog) => {
    message = dialog.message;
    return "Cancel";
  });
  await app.press("label:Stack actions");
  await app.press("label:Copy Share TOML");
  await app.waitUntil(() => Boolean(message));
  expect(message?.includes("Local writer")).toBe(true);
  expect(calls.includes("stack.export")).toBe(false);
  app.onDialog(() => "Copy Share TOML");
  await app.press("label:Stack actions");
  await app.press("label:Copy Share TOML");
  await app.waitUntil(() => calls.includes("stack.export"));
});
