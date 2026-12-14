import { getDocs } from "firebase/firestore";
import { Post } from "../../../src/lib/utils/Post";
import {
  fetchSingleNode,
  rememberProposalIds,
} from "../../../src/lib/utils/ontology.helpers";

jest.mock("firebase/firestore", () => ({
  collection: jest.fn(),
  documentId: jest.fn(),
  getDocs: jest.fn(),
  limit: jest.fn(),
  query: jest.fn(),
  where: jest.fn(),
}));

jest.mock("../../../src/lib/firestoreClient/collections", () => ({
  NODES: "nodes",
}));

jest.mock("../../../src/lib/utils/helpers", () => ({
  recordLogs: jest.fn(),
}));

jest.mock("../../../src/lib/utils/Post", () => ({ Post: jest.fn() }));

const post = Post as jest.Mock;
const docs = getDocs as jest.Mock;

describe("a skill read as a node", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    docs.mockResolvedValue({ docs: [] });
  });

  it("reads the proposal through the review API, as a temporary node", async () => {
    post.mockResolvedValue({
      proposals: [
        {
          id: "skill_app_1",
          nodeId: "n1",
          nodeTitle: "Review Code",
          appName: "app",
          skillFlowchart: {
            skillName: "autoreview",
            proposedNode: { description: "Reads a diff", parentId: "n1" },
          },
        },
      ],
    });

    const node = await fetchSingleNode({} as any, "skill_app_1", "app");

    expect(post).toHaveBeenCalledWith(
      "/review/proposals",
      { action: "list", appName: "app", proposalIds: ["skill_app_1"] },
      false,
    );
    expect(node).toMatchObject({
      id: "skill_app_1",
      title: "(AI skill) autoreview",
      appName: "app",
      properties: { description: "Reads a diff" },
      _temporary: true,
    });
  });

  it("does not call the API without an app to scope it to", async () => {
    expect(await fetchSingleNode({} as any, "skill_app_1")).toBeNull();
    expect(post).not.toHaveBeenCalled();
  });

  it("returns no node when the proposal is not there", async () => {
    post.mockResolvedValue({ proposals: [] });
    expect(await fetchSingleNode({} as any, "skill_app_1", "app")).toBeNull();
  });

  it("asks about an id that is neither a node nor a proposal once per page", async () => {
    post.mockResolvedValue({ proposals: [] });
    await Promise.all([
      fetchSingleNode({} as any, "gone-1", "app"),
      fetchSingleNode({} as any, "gone-1", "app"),
    ]);
    await fetchSingleNode({} as any, "gone-1", "app");
    expect(post).toHaveBeenCalledTimes(1);
  });

  it("asks again for a proposal it found, since a review can change it", async () => {
    post.mockResolvedValue({
      proposals: [{ id: "skill_app_7", nodeId: "n1", skillFlowchart: {} }],
    });
    await fetchSingleNode({} as any, "skill_app_7", "app");
    await fetchSingleNode({} as any, "skill_app_7", "app");
    expect(post).toHaveBeenCalledTimes(2);
  });

  it("goes straight to a proposal the review listed, without looking among the nodes", async () => {
    rememberProposalIds("app", ["skill_app_8"]);
    post.mockResolvedValue({
      proposals: [{ id: "skill_app_8", nodeId: "n1", skillFlowchart: {} }],
    });
    expect(await fetchSingleNode({} as any, "skill_app_8", "app")).toMatchObject(
      { id: "skill_app_8", _temporary: true },
    );
    expect(docs).not.toHaveBeenCalled();
    // only for that app
    post.mockResolvedValue({ proposals: [] });
    await fetchSingleNode({} as any, "skill_app_8", "other-app");
    expect(docs).toHaveBeenCalledTimes(1);
  });

  it("does not ask again right after the API refused, and does not throw", async () => {
    post.mockRejectedValue("Only proposal reviewers can do this");
    expect(await fetchSingleNode({} as any, "refused-1", "app")).toBeNull();
    expect(await fetchSingleNode({} as any, "refused-1", "app")).toBeNull();
    expect(post).toHaveBeenCalledTimes(1);
  });
});
