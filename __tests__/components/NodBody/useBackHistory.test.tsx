/**
 * @jest-environment jsdom
 */
import { act, renderHook } from "@testing-library/react";
import {
  BACK_HISTORY_LIMIT,
  useBackHistory,
} from "../../../src/components/NodBody/useBackHistory";

type Open = { id: string; _temporary?: boolean };

// A page that opens whatever it is asked to, unless the node is missing.
const setup = (missing: string[] = []) => {
  const navigate = jest.fn();
  const hook = renderHook(
    ({ node }: { node: Open }) => useBackHistory(node, navigate),
    { initialProps: { node: { id: "a" } } },
  );
  const open = (node: Open) => hook.rerender({ node });
  navigate.mockImplementation((id: string) => {
    if (!missing.includes(id)) open({ id });
  });
  return { hook, open, navigate };
};

describe("useBackHistory", () => {
  it("has nothing to go back to at first", () => {
    const { hook } = setup();
    expect(hook.result.current.backTo).toBeNull();
  });

  it("goes back through the nodes opened, newest first", () => {
    const { hook, open, navigate } = setup();
    open({ id: "b" });
    open({ id: "c" });
    expect(hook.result.current.backTo).toBe("b");

    act(() => hook.result.current.goBack());
    expect(navigate).toHaveBeenLastCalledWith("b");
    expect(hook.result.current.backTo).toBe("a");

    act(() => hook.result.current.goBack());
    expect(navigate).toHaveBeenLastCalledWith("a");
    expect(hook.result.current.backTo).toBeNull();
  });

  it("adds nothing when the same node renders again, as its full copy", () => {
    const { hook, open } = setup();
    open({ id: "b" });
    open({ id: "b" });
    expect(hook.result.current.backTo).toBe("a");
    act(() => hook.result.current.goBack());
    expect(hook.result.current.backTo).toBeNull();
  });

  it("records the next node after a Back that could not open its node", () => {
    const { hook, open } = setup(["b"]);
    open({ id: "b" });
    open({ id: "c" });
    // b is gone: Back stays on c.
    act(() => hook.result.current.goBack());
    expect(hook.result.current.backTo).toBe("a");
    // The next node opened still records c.
    open({ id: "d" });
    expect(hook.result.current.backTo).toBe("c");
  });

  it("never goes back to a skill's proposal, which is not stored", () => {
    const { hook, open } = setup();
    open({ id: "skill", _temporary: true });
    open({ id: "c" });
    expect(hook.result.current.backTo).toBe("a");
  });

  it("keeps the last BACK_HISTORY_LIMIT nodes", () => {
    const { hook, open } = setup();
    for (let i = 1; i <= BACK_HISTORY_LIMIT + 5; i++) open({ id: `n${i}` });
    let steps = 0;
    while (hook.result.current.backTo) {
      act(() => hook.result.current.goBack());
      steps += 1;
    }
    expect(steps).toBe(BACK_HISTORY_LIMIT);
  });

  it("keeps one goBack across renders", () => {
    const { hook, open } = setup();
    const first = hook.result.current.goBack;
    open({ id: "b" });
    expect(hook.result.current.goBack).toBe(first);
  });
});
