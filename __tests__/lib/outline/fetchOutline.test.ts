import { fetchOutlineLevel } from "../../../src/lib/outline/fetchOutline";
import { getIdToken } from "../../../src/lib/firestoreClient/auth";

jest.mock("../../../src/lib/firestoreClient/auth", () => ({
  getIdToken: jest.fn(),
}));

const mockToken = getIdToken as jest.Mock;
const level = {
  node: { id: "p", title: "P", nodeType: "activity", specializations: [] },
  children: [{ id: "a", title: "A", nodeType: "activity", childCount: 1 }],
};
const reply = (status: number, body: unknown = {}) =>
  ({ ok: status < 400, status, json: async () => body }) as Response;

describe("reading a level of the outline from the server", () => {
  const fetchMock = jest.fn();
  beforeEach(() => {
    mockToken.mockReset();
    fetchMock.mockReset();
    (global as any).fetch = fetchMock;
  });

  it("asks nothing without a signed-in user", async () => {
    mockToken.mockResolvedValue(undefined);
    await expect(fetchOutlineLevel("app", "p")).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reads the level, as the builders take it", async () => {
    mockToken.mockResolvedValue("token");
    fetchMock.mockResolvedValue(reply(200, level));
    const read = await fetchOutlineLevel("my app", "p");
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/nodes/outline?appName=my+app&nodeId=p",
      { headers: { Authorization: "Bearer token" } },
    );
    expect(read).toEqual({
      full: level.node,
      childDocs: { a: level.children[0] },
    });
  });

  it("asks again with a fresh token when the first is refused", async () => {
    mockToken.mockImplementation(async (force?: boolean) =>
      force ? "fresh" : "stale",
    );
    fetchMock
      .mockResolvedValueOnce(reply(401))
      .mockResolvedValueOnce(reply(200, level));
    await expect(fetchOutlineLevel("app", "p")).resolves.not.toBeNull();
    expect(fetchMock).toHaveBeenLastCalledWith(expect.any(String), {
      headers: { Authorization: "Bearer fresh" },
    });
  });

  it("fails when the server does not send the level", async () => {
    mockToken.mockResolvedValue("token");
    fetchMock.mockResolvedValue(reply(500));
    await expect(fetchOutlineLevel("app", "p")).rejects.toThrow("500");
  });
});
