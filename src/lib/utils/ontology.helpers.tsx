import { Box, Skeleton } from "@mui/material";
import {
  collection,
  documentId,
  getDocs,
  limit,
  query,
  where,
} from "firebase/firestore";

import { NODES } from "@components/lib/firestoreClient/collections";
import { recordLogs } from "@components/lib/utils/helpers";
import { Post } from "@components/lib/utils/Post";
import { INode } from "@components/types/INode";

export const AddContext = (nodes: any, nodesObject: any): INode[] => {
  for (let node of nodes) {
    if (node.nodeType === "context" && Array.isArray(node.properties.context)) {
      const contextId = node.properties.context[0].nodes[0]?.id;
      if (nodesObject[contextId]) {
        node.context = {
          id: contextId,
          title: nodesObject[contextId].title,
        };
      }
    }
  }
  return nodes;
};

// Helper function to extract all related node IDs from a given node
export const extractRelatedNodeIds = (node: INode): string[] => {
  const ids = new Set<string>();

  // Add the node itself
  ids.add(node.id);

  // Add generalizations
  node.generalizations?.forEach((collection) => {
    collection.nodes?.forEach((n) => ids.add(n.id));
  });

  // Add specializations
  node.specializations?.forEach((collection) => {
    // For unclassified nodes, avoid loading snapshots for specializations
    if (!node.unclassified) {
      collection.nodes?.forEach((n) => ids.add(n.id));
    }
  });

  // Add all properties that reference other nodes
  Object.values(node.properties || {}).forEach((propValue) => {
    if (Array.isArray(propValue)) {
      propValue.forEach((collection) => {
        collection.nodes?.forEach((n: any) => ids.add(n.id));
      });
    }
  });

  // Add inheritance references
  Object.values(node.inheritance || {}).forEach((inh: any) => {
    if (inh?.ref) ids.add(inh.ref);
  });

  return Array.from(ids);
};

// Helper function to split array into chunks (Firestore 'in' query has 30 item limit)
export const chunkArray = <T,>(array: T[], size: number): T[][] => {
  const chunks: T[][] = [];
  for (let i = 0; i < array.length; i += size) {
    chunks.push(array.slice(i, i + size));
  }
  return chunks;
};

/** How long a failed or refused proposal lookup is remembered. */
const FAILED_LOOKUP_MS = 30_000;
/**
 * Proposal lookups by app and id: those in flight, so the same id is asked
 * once, and those that found nothing. Any id that is not a node (a deleted
 * node, a stale link) comes here, and every request costs an ID token, so an
 * id is asked at most once per page. A found proposal is not kept: its status
 * changes when it is reviewed.
 */
const proposalLookups = new Map<string, Promise<any | null>>();

const lookUpProposal = (appName: string, id: string): Promise<any | null> => {
  const key = `${appName}\u0000${id}`;
  const known = proposalLookups.get(key);
  if (known) return known;
  const lookup = Post<{ proposals: any[] }>(
    "/review/proposals",
    { action: "list", appName, proposalIds: [id] },
    // Not sent twice: someone who is not a reviewer is refused every time.
    false,
  )
    .then(
      (res) => res.proposals?.[0] ?? null,
      () => {
        setTimeout(() => proposalLookups.delete(key), FAILED_LOOKUP_MS);
        return null;
      },
    )
    .then((data) => {
      if (data) proposalLookups.delete(key);
      return data;
    });
  proposalLookups.set(key, lookup);
  return lookup;
};

/** Ids known to be proposals, by app: no node has them, so opening one does
 * not first look for it among the nodes. */
const knownProposalIds = new Set<string>();

/** Notes ids that are proposals (the review's list of them), so opening one
 * goes straight to the proposal. */
export const rememberProposalIds = (appName: string, ids: string[]) => {
  for (const id of ids) knownProposalIds.add(`${appName}\u0000${id}`);
};

// Helper function to fetch a single node from Firestore
// When appName is provided, validates if the node belongs to that app after fetching
export const fetchSingleNode = async (
  db: any,
  nodeId: string,
  appName?: string,
): Promise<INode | null> => {
  try {
    const isProposal =
      !!appName && knownProposalIds.has(`${appName}\u0000${nodeId}`);
    const nodeSnap = isProposal
      ? null
      : await getDocs(
          query(
            collection(db, NODES),
            where(documentId(), "==", nodeId),
            where("deleted", "==", false),
            limit(1),
          ),
        );

    if (nodeSnap && nodeSnap.docs.length > 0) {
      const docSnap = nodeSnap.docs[0];
      const node = { id: docSnap.id, ...docSnap.data() } as INode;

      if (appName && node.appName !== appName) {
        return null;
      }

      return node;
    }

    // A skill is not written as a node: its proposal is read through the
    // review API, which the reviewers may use (the browser cannot read
    // `proposals` directly), and the page builds a temporary node in this UI
    // from it. The node is never saved; a reload shows the ontology alone.
    if (!appName) return null;
    const data: any = await lookUpProposal(appName, nodeId);
    if (!data) return null;
    const skill = data.skillFlowchart;
    const proposed = skill?.proposedNode;
    // A proposal from a skill is titled by the skill's readable title, else
    // its catalog name; a proposed activity not in the ontology yet by its
    // proposed title.
    const skillName = skill?.skillTitle || skill?.skillName;
    // The parent the page uses to place the temporary node in the outline:
    // the activity the skill is proposed under, else the activity it maps
    // to. `pathIds` is left out so the page walks this parent's own ancestors
    // — the row is then nested under them, not shown as a separate root.
    const parentId =
      proposed?.parentId ||
      (typeof data.parentId === "string" ? data.parentId : null) ||
      data.nodeId;
    return {
      id: nodeId,
      title: skillName
        ? `(AI skill) ${skillName}`
        : String(proposed?.title || data.nodeTitle || nodeId),
      appName,
      // The page reads these before it knows the node is temporary, and
      // leaves it out of the user's saved place: it lives in this UI only.
      specializations: [],
      generalizations: [],
      // The title reads its inherited mode before the node exists.
      inheritance: {},
      propertyType: {},
      resolvedParts: [],
      _temporary: true,
      properties: { description: proposed?.description || "" },
      // The review card draws the skill's flowchart and SKILL.md; the page
      // renders it for this node without storing a proposal.
      ...(skill ? { _skillProposal: data } : {}),
      ...(parentId
        ? {
            parentIds: [parentId],
            primaryParentId: parentId,
          }
        : {}),
    } as unknown as INode;
  } catch (error: any) {
    console.error("Error fetching single node:", error);
    recordLogs({
      type: "error",
      error: JSON.stringify({
        name: error.name,
        message: error.message,
      }),
    });
    return null;
  }
};

// Helper function to fetch the root node for an app
export const fetchRootNode = async (
  db: any,
  appName: string,
): Promise<INode | null> => {
  try {
    const rootSnap = await getDocs(
      query(
        collection(db, NODES),
        where("root", "==", true),
        where("appName", "==", appName),
        where("deleted", "==", false),
        limit(1),
      ),
    );
    if (rootSnap.docs.length > 0) {
      const rootDoc = rootSnap.docs[0];
      return { id: rootDoc.id, ...rootDoc.data() } as INode;
    }
    return null;
  } catch (error: any) {
    console.error("Error fetching root node:", error);
    return null;
  }
};

export const TreeOutlineSkeleton = () => {
  const indentPx = 18;
  const rowH = 30;

  const lineColor = (theme: any) =>
    theme.palette.mode === "dark"
      ? "rgba(255,255,255,0.10)"
      : "rgba(0,0,0,0.10)";

  // Hand-tuned outline that reads like a real expanded tree.
  // `lines` indicates which ancestor columns should keep a vertical line.
  const rows: Array<{
    depth: number;
    lines: boolean[];
    width: string;
    hasToggle?: boolean;
  }> = [
    { depth: 0, lines: [], width: "62%", hasToggle: true },
    { depth: 1, lines: [true], width: "54%", hasToggle: true },
    { depth: 2, lines: [true, true], width: "68%", hasToggle: true },
    { depth: 3, lines: [true, true, true], width: "56%", hasToggle: true },
    { depth: 4, lines: [true, true, true, true], width: "48%" },
    { depth: 4, lines: [true, true, true, true], width: "70%" },
    { depth: 3, lines: [true, true, true], width: "52%" },
    { depth: 2, lines: [true, true], width: "64%", hasToggle: true },
    { depth: 3, lines: [true, true, true], width: "46%" },
    { depth: 3, lines: [true, true, true], width: "58%" },
    { depth: 1, lines: [true], width: "60%", hasToggle: true },
    { depth: 2, lines: [true, true], width: "50%" },
    { depth: 2, lines: [true, true], width: "72%" },
    { depth: 0, lines: [], width: "55%", hasToggle: true },
    // Extra rows to better fill the panel while loading
    { depth: 1, lines: [true], width: "63%" },
    { depth: 2, lines: [true, true], width: "47%", hasToggle: true },
    { depth: 3, lines: [true, true, true], width: "69%" },
    { depth: 4, lines: [true, true, true, true], width: "52%" },
    { depth: 3, lines: [true, true, true], width: "60%" },
    { depth: 2, lines: [true, true], width: "57%" },
    { depth: 1, lines: [true], width: "49%", hasToggle: true },
    { depth: 2, lines: [true, true], width: "66%" },
    { depth: 0, lines: [], width: "58%" },
  ];

  return (
    <Box sx={{ px: 1, pt: 1, minHeight: "70vh" }}>
      {rows.map((r, i) => (
        <Box
          key={i}
          sx={{
            display: "flex",
            alignItems: "center",
            height: `${rowH}px`,
          }}
        >
          {/* Connector columns */}
          <Box
            sx={{
              display: "flex",
              alignItems: "stretch",
              width: `${r.depth * indentPx}px`,
              height: "100%",
              flex: "0 0 auto",
            }}
          >
            {new Array(r.depth).fill(0).map((_, colIdx) => {
              const showVertical = r.lines[colIdx];
              const isLastCol = colIdx === r.depth - 1;
              return (
                <Box
                  key={colIdx}
                  sx={{
                    position: "relative",
                    width: `${indentPx}px`,
                    height: "100%",
                    flex: "0 0 auto",
                    "&::before": showVertical
                      ? {
                          content: '""',
                          position: "absolute",
                          left: "50%",
                          top: 0,
                          bottom: 0,
                          width: "1px",
                          transform: "translateX(-0.5px)",
                          backgroundColor: lineColor,
                        }
                      : undefined,
                    "&::after": isLastCol
                      ? {
                          content: '""',
                          position: "absolute",
                          left: "50%",
                          top: "50%",
                          width: "10px",
                          height: "1px",
                          transform: "translateY(-0.5px)",
                          backgroundColor: lineColor,
                        }
                      : undefined,
                  }}
                />
              );
            })}
          </Box>

          {/* Toggle placeholder (like expand/collapse chevron) */}
          <Box sx={{ width: 18, mr: 0.75, flex: "0 0 auto" }}>
            {r.hasToggle ? (
              <Skeleton
                variant="rounded"
                width={14}
                height={14}
                animation="wave"
                sx={{
                  borderRadius: "4px",
                  bgcolor: (theme) =>
                    theme.palette.mode === "dark"
                      ? "rgba(255,255,255,0.06)"
                      : "rgba(0,0,0,0.06)",
                }}
              />
            ) : (
              <Box sx={{ width: 14, height: 14 }} />
            )}
          </Box>

          {/* Node bullet */}
          <Skeleton
            variant="circular"
            width={12}
            height={12}
            animation="wave"
            sx={{
              mr: 1,
              bgcolor: (theme) =>
                theme.palette.mode === "dark"
                  ? "rgba(255,255,255,0.08)"
                  : "rgba(0,0,0,0.08)",
            }}
          />

          {/* Label */}
          <Skeleton
            variant="rounded"
            height={16}
            width={r.width}
            animation="wave"
            sx={{
              borderRadius: "10px",
              bgcolor: (theme) =>
                theme.palette.mode === "dark"
                  ? "rgba(255,255,255,0.08)"
                  : "rgba(0,0,0,0.08)",
            }}
          />
        </Box>
      ))}
    </Box>
  );
};
