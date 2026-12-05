import { describe, expect, it } from "vitest";
import { parseSelection, selectionValue } from "../apps/office/src/features/agents/ui/inspector/selection.ts";
import { absentFrom, agentIdOf, doingAt, peopleOf, personOf, personOfThread, signsOf, speakerOf, statesOf, withApprovals } from "../apps/office/src/features/agents/ui/office/seats.ts";
import { addressOf } from "../apps/office/src/features/agents/person.ts";
import { OfficeSimulation } from "../apps/office/src/features/agents/world/simulation.ts";

const agent = (id: string, role: string, x: number) => ({ id, name: id, role, desk: { x, y: 1 } }) as never;
const AGENTS = [agent("chef", "ceo", 1), agent("developer", "coding-agent", 2), agent("reviewer", "qa-reviewer", 3)];
const seat = (id: string, change: object = {}) => ({ id, kind: id === "cloud" ? "cloud" : "node", name: id, status: "online", occupant: { id: `developer@${id}` }, jobs: [], recent: [], ...change }) as never;
const job = (change: object = {}) => ({ taskId: "t", title: "Ticket", projectId: "a", threadId: "x", phase: "coding", startedAt: 100, ...change });
const state = (activity: string) => ({ activity, since: 5, bubble: "" }) as never;
const ids = (people: { id: string }[]) => people.map(({ id }) => id);

describe("a machine is a workplace (S2)", () => {
  it("shows one developer per seat, and the one agent when seats are not known", () => {
    expect(ids(peopleOf(AGENTS, [seat("node:1"), seat("node:2"), seat("cloud")]))).toEqual(["chef", "developer@node:1", "developer@node:2", "developer@cloud", "reviewer"]);
    expect(peopleOf(AGENTS, [])).toBe(AGENTS);
  });

  it("lets the seat with a job work and keeps everything else in the cloud", () => {
    const seats = [seat("node:1", { jobs: [job()] }), seat("node:2"), seat("cloud")];
    const states = statesOf({ chef: state("idle"), developer: state("working") }, seats);
    expect(states["developer@node:1"]?.activity).toBe("working");
    expect(states["developer@node:2"]?.activity).toBe("idle");
    expect(states["developer@cloud"]?.activity).toBe("idle");
    expect(states.developer).toBeUndefined();
    // No job anywhere: the developer answers in a conversation, which runs in the cloud.
    expect(statesOf({ developer: state("working") }, [seat("node:1"), seat("cloud")])["developer@cloud"]?.activity).toBe("working");
    // The only seat with a job is the one that waits for an approval.
    expect(statesOf({ developer: state("waiting") }, seats)["developer@node:1"]?.activity).toBe("waiting");
  });

  it("waits instead of working while its job waits for an approval", () => {
    const seats = [seat("node:1"), seat("cloud", { jobs: [job({ status: "waiting_approval" })] })];
    const states = statesOf({ developer: state("idle") }, seats);
    expect(states["developer@cloud"]?.activity).toBe("waiting");
    expect(doingAt(seats[1]!)).toBe("wartet auf deine Freigabe");
    expect(signsOf(seats, (id) => id)["developer@cloud"]).toMatchObject({ text: "wartet auf dich", working: false });
    // Asked something meanwhile, he answers: that is work.
    expect(statesOf({ developer: state("working") }, seats, [{ person: "developer@cloud", activity: "working", since: 1 }])["developer@cloud"]?.activity).toBe("working");
    expect(withApprovals({ chef: state("idle"), reviewer: state("working") }, ["chef", "reviewer"])).toMatchObject({ chef: { activity: "waiting" }, reviewer: { activity: "working" } });
  });

  it("knows at which seat a conversation belongs", () => {
    const seats = [seat("node:1", { conversations: ["talk"], recent: [{ threadId: "old" }] }), seat("node:2", { jobs: [job()] }), seat("cloud")];
    expect(["talk", "old", "x", "unknown"].map((thread) => personOfThread(seats, "developer", thread))).toEqual(["developer@node:1", "developer@node:1", "developer@node:2", "developer@cloud"]);
    expect(personOfThread(seats, "chef", "talk")).toBe("chef");
    expect(speakerOf(seats, { agentId: "developer", threadId: "new", data: { nodeId: "2" } })).toBe("developer@node:2");
    expect(speakerOf(seats, { threadId: "new" })).toBeNull();
    // A conversation that began a moment ago is in no list yet: the API names its seat with every event and delta.
    expect(speakerOf(seats, { agentId: "developer", threadId: "new", seatId: "node:1" })).toBe("developer@node:1");
    expect(personOfThread(seats, "developer", "new", "node:2")).toBe("developer@node:2");
    expect(personOfThread(seats, "developer", "new", "node:gone")).toBe("developer@cloud");
    expect(["chef", "developer@cloud", "developer@node:1"].map(addressOf)).toEqual([{ agentId: "chef", seatId: null }, { agentId: "developer", seatId: null }, { agentId: "developer", seatId: "node:1" }]);
  });

  it("works at two seats at the same time", () => {
    const seats = [seat("node:1", { jobs: [job()] }), seat("cloud", { jobs: [job({ phase: null })] })];
    const states = statesOf({ developer: state("idle") }, seats);
    expect([states["developer@node:1"]?.activity, states["developer@cloud"]?.activity]).toEqual(["working", "working"]);
    expect(seats.map(doingAt)).toEqual(["programmiert", "arbeitet"]);
  });

  it("knows who stands for the developer, and that nobody sits at an offline machine", () => {
    const seats = [seat("node:1", { status: "offline", jobs: [job()] }), seat("node:2", { jobs: [job()] }), seat("cloud")];
    expect(personOf(seats, "developer")).toBe("developer@node:2");
    expect(personOf([seat("cloud")], "developer")).toBe("developer@cloud");
    expect(personOf(seats, "reviewer")).toBe("reviewer");
    expect(agentIdOf(seats, "developer@node:2")).toBe("developer");
    expect(absentFrom(seats)).toEqual(["developer@node:1"]);
  });

  it("names the machine and its project on the desk", () => {
    const signs = signsOf([seat("node:1", { jobs: [job()] }), seat("node:2", { status: "offline" }), seat("cloud")], (id) => `Projekt ${id}`);
    expect(signs["developer@node:1"]).toMatchObject({ seatId: "node:1", text: "Projekt a", working: true });
    expect(signs["developer@node:2"]).toMatchObject({ text: "offline", online: false, working: false });
    expect(signs["developer@cloud"]).toMatchObject({ text: "frei" });
    expect(signsOf([seat("node:3", { readiness: { state: "blocked", blockers: ["no_containers"] } })], (id) => id)["developer@node:3"]).toMatchObject({ text: "nicht bereit", online: true, working: false });
  });

  it("gives every seat a desk, and an empty one to whoever is away", () => {
    const people = peopleOf(AGENTS, [seat("node:1"), seat("node:2"), seat("cloud")]);
    const simulation = new OfficeSimulation(people as never, {}, 1_000_000);
    const desks = ["developer@node:1", "developer@node:2", "developer@cloud"].map((id) => simulation.plan.desks.get(id)?.id);
    expect(new Set(desks).size).toBe(3);
    simulation.setPresent("developer@node:2", false);
    expect(simulation.view("developer@node:2")).toBeNull();
    expect(simulation.roomOf("developer@node:2")).toBeNull();
    simulation.advance(1_060_000);
    expect(simulation.view("developer@node:2")).toBeNull();
    simulation.setPresent("developer@node:2", true);
    expect(simulation.view("developer@node:2")).not.toBeNull();
  });

  it("has an address", () => {
    for (const id of ["cloud", "node:ad50e3f2-e171-47a0-9c46-947c38f70ef1"]) {
      const selection = { kind: "seat" as const, id };
      expect(parseSelection(new URLSearchParams({ select: selectionValue(selection) }))).toEqual(selection);
    }
    for (const value of ["seat:", "seat:node:", "seat:node:../x", "seat:other:1"]) expect(parseSelection(new URLSearchParams({ select: value }))).toBeNull();
  });
});
