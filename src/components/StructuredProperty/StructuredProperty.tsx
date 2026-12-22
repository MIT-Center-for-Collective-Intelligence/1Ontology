import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import AddIcon from "@mui/icons-material/Add";
import {
  Box,
  Button,
  Typography,
  Tooltip,
  Paper,
  useTheme,
  useMediaQuery,
  IconButton,
  Slide,
} from "@mui/material";
import CloseIcon from "@mui/icons-material/Close";
import SyncedSpinner from "@components/components/SyncedSpinner";
import {
  capitalizeFirstLetter,
  getPropertyValue,
  getTitle,
  getTooltipHelper,
  lowercaseFirstLetter,
} from "@components/lib/utils/string.utils";
import {
  getGeneralizationParts,
  getAllGeneralizations,
} from "@components/lib/utils/partsHelper";
import {
  ICollection,
  ILinkNode,
  InheritedPartsDetail,
  INode,
  IPartsInheritance,
} from "@components/types/INode";
import {
  applyRemove,
  applyReplace,
  applySwitchSource,
  applyToggleOptional,
  classifySort,
  convertToOverlay,
  providersOf,
  resolveParts,
  toPartsNode,
  PartsGraph,
} from "@components/lib/server/partsModel";
import {
  DISPLAY,
  UNCLASSIFIED,
  OPTIONAL_PART_SYMBOL,
} from "@components/lib/CONSTANTS";
import {
  collection,
  doc,
  getDoc,
  getFirestore,
  updateDoc,
} from "firebase/firestore";
import EditIcon from "@mui/icons-material/Edit";
import {
  recordLogs,
  saveNewChangeLog,
  unlinkPropertyOf,
  updateInheritance,
  updatePartsAndPartsOf,
  updatePropertyOf,
} from "@components/lib/utils/helpers";
import SelectInheritance from "../SelectInheritance/SelectInheritance";
import PartInheritanceModeButton, {
  InheritanceMode,
} from "../Common/PartInheritanceModeButton";
import { setPropertyInheritanceMode } from "@components/lib/utils/propertyInheritanceMode";
import VisualizeTheProperty from "./VisualizeTheProperty";
import CollectionStructure from "./CollectionStructure";
import PropertyContributors from "./PropertyContributors";
import { NODES } from "@components/lib/firestoreClient/collections";
import { Post } from "@components/lib/utils/Post";
import { pendingWrites } from "@components/lib/utils/pendingWrites";
import {
  makeResolvedOf,
  useResolvedParts,
} from "@components/lib/hooks/useResolvedParts";
import InheritedPartsLegend from "../Common/InheritedPartsLegend";
import EditProperty from "../AddPropertyForm/EditProperty";
import StructuredPropertySelector from "./StructuredPropertySelector";
import PartViewer from "./PartViewer";

const INITIAL_LOAD_COUNT = 20;
const LOAD_MORE_COUNT = 20;

interface PaginatedCollection extends ICollection {
  allNodes?: ILinkNode[];
  isLoadMore?: boolean;
  loadedCount?: number;
}

interface LoadMoreNode extends ILinkNode {
  id: string;
  isLoadMore: boolean;
  displayText: string;
  parentCollection: string;
}

type IStructuredPropertyProps = {
  currentVisibleNode: INode;
  editStructuredProperty: any;
  setSelectedProperty: any;
  navigateToNode: any;
  setSnackbarMessage: any;
  setCurrentVisibleNode: any;
  property: string;
  relatedNodes: { [id: string]: INode };
  fetchNode: (nodeId: string, force?: boolean) => Promise<INode | null>;
  addNodesToCache?: (
    nodes: { [id: string]: INode },
    parentNodeId?: string,
  ) => void;
  locked: boolean;
  selectedDiffNode: any;
  confirmIt: any;
  onGetPropertyValue: any;
  currentImprovement: any;
  cloneNode?: any;
  handleCloseAddLinksModel?: any;
  selectedProperty?: any;
  setSearchValue?: any;
  searchValue?: any;
  searchResultsForSelection?: any;
  checkedItems?: any;
  setCheckedItems?: any;
  setCheckedItemsCopy?: any;
  checkedItemsCopy?: any;
  handleCloning?: any;
  user?: any;
  selectFromTree?: any;
  expandedNodes?: any;
  setExpandedNodes?: any;
  handleToggle?: any;
  getPath?: any;
  handleSaveLinkChanges?: any;
  checkDuplicateTitle?: any;
  cloning?: any;
  addACloneNodeQueue?: any;
  setClonedNodesQueue?: any;
  clonedNodesQueue?: any;
  newOnes?: any;
  setNewOnes?: any;
  loadingIds: any;
  setLoadingIds: any;
  editableProperty?: ICollection[];
  setEditableProperty?: any;
  removedElements: any;
  setRemovedElements: any;
  addedElements: any;
  setAddedElements: any;
  glowIds: Set<string>;
  setGlowIds: any;
  selectedCollection: any;
  appName?: string;
  enableEdit: boolean;
  inheritanceDetails?: any;
  inheritedPartsDetails?: InheritedPartsDetail[] | null;
  deleteProperty?: Function;
  modifyProperty?: Function;
  onInstantTreeUpdate?: (updateFn: (treeData: any[]) => any[]) => void;
  /**
   * For `specializations`: "regular" shows the nodes that are not O*NET tasks,
   * "onet" shows the O*NET tasks under "O*NET Activities". "all" (the
   * default) shows the collection as stored.
   */
  specializationsView?: "all" | "regular" | "onet";
};

const StructuredProperty = ({
  currentVisibleNode,
  editStructuredProperty,
  navigateToNode,
  setSnackbarMessage,
  setCurrentVisibleNode,
  property,
  relatedNodes,
  fetchNode,
  addNodesToCache,
  locked,
  selectedDiffNode,
  confirmIt,
  onGetPropertyValue,
  currentImprovement,
  cloneNode,
  handleCloseAddLinksModel,
  selectedProperty,
  setSearchValue,
  searchValue,
  searchResultsForSelection,
  checkedItems,
  setCheckedItems,
  setCheckedItemsCopy,
  checkedItemsCopy,
  handleCloning,
  user,
  selectFromTree,
  expandedNodes,
  setExpandedNodes,
  handleToggle,
  getPath,
  handleSaveLinkChanges,
  checkDuplicateTitle,
  cloning,
  addACloneNodeQueue,
  setClonedNodesQueue,
  clonedNodesQueue,
  newOnes,
  setNewOnes,
  loadingIds,
  setLoadingIds,
  editableProperty,
  setEditableProperty,
  removedElements,
  setRemovedElements,
  addedElements,
  setAddedElements,
  glowIds,
  setGlowIds,
  selectedCollection,
  appName,
  enableEdit,
  deleteProperty,
  modifyProperty,
  onInstantTreeUpdate,
  inheritanceDetails,
  inheritedPartsDetails,
  specializationsView,
}: IStructuredPropertyProps) => {
  const theme = useTheme();
  const isMobile = useMediaQuery("(max-width:599px)");
  const [openAddCollection, setOpenAddCollection] = useState(false);
  const BUTTON_COLOR = theme.palette.mode === "dark" ? "#373739" : "#dde2ea";
  const [displayOptional, setDisplayOptional] = useState(false);
  const [showTopOptionalLegend, setShowTopOptionalLegend] = useState(true);
  const [editProperty, setEditProperty] = useState("");
  const [newPropertyValue, setNewPropertyValue] = useState("");

  const [paginationState, setPaginationState] = useState<Map<string, number>>(
    new Map(),
  );
  const [loadingStates, setLoadingStates] = useState<Set<string>>(new Set());
  const db = getFirestore();

  const processCollectionData = useCallback(
    (collections: ICollection[]): PaginatedCollection[] => {
      if (property !== "specializations") return collections;

      return collections.map((collection) => {
        if (
          !currentVisibleNode.unclassified ||
          !collection.nodes ||
          collection.nodes.length <= INITIAL_LOAD_COUNT
        ) {
          return {
            ...collection,
            allNodes: collection.nodes ? [...collection.nodes] : [],
          };
        }

        const loadedCount =
          paginationState.get(collection.collectionName) || INITIAL_LOAD_COUNT;
        const allNodes = [...collection.nodes];
        const visibleNodes = allNodes.slice(0, loadedCount);
        const remainingCount = allNodes.length - loadedCount;

        const processedCollection: PaginatedCollection = {
          ...collection,
          nodes: [...visibleNodes],
          allNodes,
          loadedCount,
        };

        if (remainingCount > 0) {
          const loadMoreNode: LoadMoreNode = {
            id: `${collection.collectionName}-load-more`,
            isLoadMore: true,
            displayText: `Show ${Math.min(remainingCount, LOAD_MORE_COUNT)} more specializations`,
            parentCollection: collection.collectionName,
          };
          processedCollection.nodes.push(loadMoreNode);
        }

        return processedCollection;
      });
    },
    [property, currentVisibleNode.unclassified, paginationState],
  );

  const handleLoadMore = useCallback(
    (loadMoreNodeId: string, collectionName: string) => {
      setLoadingStates((prev) => new Set(prev).add(loadMoreNodeId));

      setTimeout(() => {
        const currentLoaded =
          paginationState.get(collectionName) || INITIAL_LOAD_COUNT;
        const newLoadedCount = currentLoaded + LOAD_MORE_COUNT;

        setPaginationState((prev) => {
          const newState = new Map(prev);
          newState.set(collectionName, newLoadedCount);
          return newState;
        });

        setLoadingStates((prev) => {
          const newSet = new Set(prev);
          newSet.delete(loadMoreNodeId);
          return newSet;
        });
      }, 300);
    },
    [paginationState],
  );

  const { resolvedParts, loading: resolvedPartsLoading } = useResolvedParts(
    property === "parts" ? currentVisibleNode : null,
    relatedNodes,
    fetchNode,
  );

  // A node can have both ordinary specializations and O*NET tasks under it.
  // They are one collection in the data, shown as two lists here.
  const isONetView =
    property === "specializations" && specializationsView === "onet";

  const propertyValue: PaginatedCollection[] = useMemo(() => {
    try {
      let result = null;
      if (property === "specializations" || property === "generalizations") {
        result =
          currentVisibleNode[property as "specializations" | "generalizations"];
        if (property === "specializations" && specializationsView !== "all") {
          result = (result || []).map((collection) => ({
            ...collection,
            nodes: (collection.nodes || []).filter((node) => {
              const onet = !!relatedNodes[node.id]?.oNetTask;
              return specializationsView === "onet" ? onet : !onet;
            }),
          }));
        }
      } else {
        // Parts render the RESOLVED view: the ref chain resolved through
        // `partsInheritance.source` with this node's stored entries spliced in.
        if (property === "parts") {
          result = [{ collectionName: "main", nodes: resolvedParts }];
        } else {
          result =
            getPropertyValue(
              relatedNodes,
              currentVisibleNode.inheritance[property]?.ref,
              property,
            ) || currentVisibleNode?.properties[property];
        }
      }

      if (!selectedDiffNode) {
        return processCollectionData(result || []);
      }
      if (
        selectedDiffNode &&
        selectedDiffNode.modifiedProperty === property &&
        (selectedDiffNode.changeType === "delete collection" ||
          selectedDiffNode.changeType === "edit collection")
      ) {
        result = selectedDiffNode.previousValue;
      }

      let finalResult: any = [];
      const listOfChanges = [];

      if (
        selectedDiffNode &&
        selectedDiffNode.modifiedProperty === property &&
        (selectedDiffNode.changeType === "sort elements" ||
          selectedDiffNode.changeType === "remove element" ||
          selectedDiffNode.changeType === "modify elements" ||
          selectedDiffNode.changeType === "add element")
      ) {
        listOfChanges.push(JSON.parse(JSON.stringify(selectedDiffNode)));
      }

      if (
        selectedDiffNode &&
        selectedDiffNode.modifiedProperty === property &&
        selectedDiffNode.changeType === "sort elements" &&
        selectedDiffNode.changeDetails
      ) {
        const { draggableNodeId, destination, source } =
          selectedDiffNode.changeDetails;

        const sourceCollectionIndex = parseInt(source.droppableId, 10);
        const destinationCollectionIndex = parseInt(
          destination?.droppableId || "0",
          10,
        );
        const previousValue = JSON.parse(
          JSON.stringify(selectedDiffNode.previousValue),
        );
        previousValue[sourceCollectionIndex].relatedNodes[source.index].change =
          "removed";
        previousValue[sourceCollectionIndex].relatedNodes[
          source.index
        ].changeType = "sort";
        previousValue[destinationCollectionIndex].nodes.splice(
          destination.index,
          0,
          {
            id: draggableNodeId,
            change: "added",
            changeType: "sort",
            randomId: doc(collection(db, NODES)).id,
            diffElementId: `${draggableNodeId}-${property}`,
          },
        );
        return processCollectionData(previousValue);
      }

      for (let improvementChange of listOfChanges || []) {
        if (improvementChange.modifiedProperty === property) {
          improvementChange.newValue.forEach(
            (collectionNewValue: ICollection, collectionIndex: number) => {
              const collectionPrevious: ICollection =
                improvementChange.previousValue[collectionIndex];

              collectionNewValue.nodes.forEach((nodeLink) => {
                const foundInPrevious = collectionPrevious.nodes.find(
                  (prevElement: ILinkNode) => prevElement.id === nodeLink.id,
                );
                if (!foundInPrevious) {
                  nodeLink.change = "added";
                  return {
                    ...nodeLink,
                    change: "added",
                    randomId: doc(collection(db, NODES)).id,
                    diffElementId: `${nodeLink.id}-${property}`,
                  };
                }
              });
              collectionPrevious.nodes.forEach((prevElement: any) => {
                const foundInNew = collectionNewValue.nodes.find(
                  (newElement: ILinkNode) => newElement.id === prevElement.id,
                );
                if (!foundInNew) {
                  collectionNewValue.nodes.push({
                    ...prevElement,
                    change: "removed",
                    randomId: doc(collection(db, NODES)).id,
                    diffElementId: `${prevElement.id}-${property}`,
                  });
                }
              });
              finalResult.push(collectionNewValue);
            },
          );
        }
      }
      if (listOfChanges.length > 0) {
        return processCollectionData([...finalResult]);
      }
      return processCollectionData(result || []);
    } catch (error) {
      console.error(error);
      return [];
    }
  }, [
    currentVisibleNode,
    relatedNodes,
    property,
    resolvedParts,
    selectedDiffNode,
    specializationsView,
    processCollectionData,
    db,
  ]);

  const generalizationCount = (
    currentVisibleNode?.generalizations || []
  ).flatMap((c: ICollection) => c.nodes).length;

  const [isReParentPending, setIsReParentPending] = useState(false);
  const prevGenMetaRef = useRef({
    nodeId: currentVisibleNode?.id as string | undefined,
    count: generalizationCount,
  });

  useEffect(() => {
    const nodeId = currentVisibleNode?.id;
    const isRootNode =
      typeof currentVisibleNode?.root === "boolean" && currentVisibleNode.root;
    const prev = prevGenMetaRef.current;

    if (nodeId !== prev.nodeId) {
      prevGenMetaRef.current = { nodeId, count: generalizationCount };
      setIsReParentPending(false);
      return;
    }

    if (
      property === "generalizations" &&
      !isRootNode &&
      prev.count > 0 &&
      generalizationCount === 0
    ) {
      setIsReParentPending(true);
    } else if (generalizationCount > 0 || isRootNode) {
      setIsReParentPending(false);
    }

    prevGenMetaRef.current = { nodeId, count: generalizationCount };
  }, [
    currentVisibleNode?.id,
    currentVisibleNode?.root,
    generalizationCount,
    property,
  ]);

  useEffect(() => {
    if (!isReParentPending) return;
    const timeoutId = window.setTimeout(() => {
      setIsReParentPending(false);
    }, 8000);
    return () => window.clearTimeout(timeoutId);
  }, [isReParentPending]);

  const isReParenting = property === "generalizations" && isReParentPending;

  const reParentRootName = useMemo(() => {
    const nt = currentVisibleNode?.nodeType;
    const root = Object.values(relatedNodes).find(
      (n: any) => n?.root && n?.nodeType === nt && !n?.deleted,
    ) as INode | undefined;
    return root?.title || UNCLASSIFIED[nt] || "Unclassified";
  }, [relatedNodes, currentVisibleNode?.nodeType]);

  useEffect(() => {
    if (property === "parts") {
      const someAreOptional = (propertyValue[0]?.nodes || [])?.some(
        (c) => !!c.optional,
      );
      setDisplayOptional(selectedProperty === "parts" || someAreOptional);
    }
  }, [propertyValue, selectedProperty]);

  const unlinkVisible = useCallback(
    (nodeId: string) => {
      if (
        property === "generalizations" &&
        (editableProperty || propertyValue).flatMap((n) => n.nodes).length <= 1
      ) {
        return false;
      }
      if (newOnes && newOnes.has(nodeId)) {
        return true;
      }
      if (!!selectedDiffNode) {
        return false;
      }
      let numberOfGeneralizations = 0;
      if (property === "specializations") {
        for (let colGeneralization of relatedNodes[nodeId]?.generalizations ||
          []) {
          numberOfGeneralizations += colGeneralization.nodes.length;
        }
      }
      return (
        (property === "generalizations" &&
          (editableProperty || propertyValue).flatMap((n) => n.nodes).length !==
            1) ||
        (property === "specializations" && numberOfGeneralizations > 1) ||
        (property !== "generalizations" && property !== "specializations")
      );
    },
    [
      propertyValue,
      property,
      relatedNodes,
      selectedDiffNode,
      newOnes,
      editableProperty,
    ],
  );

  const getCategoryStyle = useCallback(
    (collection: string) => {
      if (!selectedDiffNode || selectedDiffNode.modifiedProperty !== property)
        return "";

      if (
        selectedDiffNode.changeType === "add collection" &&
        collection === selectedDiffNode.changeDetails.addedCollection
      ) {
        return theme.palette.mode === "dark" ? "green" : "#4ccf37";
      }
      if (
        selectedDiffNode.changeType === "delete collection" &&
        collection === selectedDiffNode.changeDetails.deletedCollection
      ) {
        return "red";
      }
      return "";
    },
    [selectedDiffNode, property],
  );

  // Function to handle sorting of draggable items
  const unlinkElement = (id: string, collectionIdx: number) => {
    setEditableProperty((prev: ICollection[]) => {
      const _prev = [...prev];
      _prev[collectionIdx].nodes = _prev[collectionIdx].nodes.filter(
        (n: ILinkNode) => n.id !== id,
      );
      return _prev;
    });
    setRemovedElements((prev: Set<string>) => {
      if (checkedItemsCopy.has(id)) {
        prev.add(id);
      }
      return prev;
    });
    setAddedElements((prev: Set<string>) => {
      prev.delete(id);
      return prev;
    });
    setCheckedItems((checkedItems: any) => {
      let _oldChecked = new Set(checkedItems);
      if (_oldChecked.has(id)) {
        _oldChecked.delete(id);
      } else {
        _oldChecked.add(id);
      }
      if (selectedProperty === "generalizations" && _oldChecked.size === 0) {
        return checkedItems;
      }
      return _oldChecked;
    });
  };

  const saveNewSpecialization = async (nId: string, collectionName: string) => {
    try {
      if (loadingIds.has(nId)) {
        return;
      }
      setLoadingIds((prev: Set<string>) => {
        const _prev = new Set(prev);
        _prev.add(nId);
        return _prev;
      });
      const queued = clonedNodesQueue[nId];
      const property = queued.property;

      // All "Add Specialization" goes through the cloning endpoint: it creates
      // the new node as a specialization of the searched node and links it into
      // this node's section (spec/gen top-level, parts/generic under properties).
      const targetId = currentVisibleNode?.id;
      const isHierarchy =
        property === "specializations" || property === "generalizations";
      const fieldKey = isHierarchy ? property : `properties.${property}`;

      setCurrentVisibleNode((prev: any) => {
        if (!prev || prev.id !== targetId) return prev;
        let base: any;
        if (isHierarchy) {
          base = prev[property];
        } else if (property === "parts") {
          base = prev.properties?.parts;
        } else {
          const ref = prev.inheritance?.[property]?.ref;
          base =
            ref && relatedNodes[ref]
              ? relatedNodes[ref].properties?.[property]
              : prev.properties?.[property];
        }
        const next: ICollection[] = JSON.parse(
          JSON.stringify(
            Array.isArray(base) && base.length
              ? base
              : [{ collectionName: "main", nodes: [] }],
          ),
        );
        let i = next.findIndex((c) => c.collectionName === collectionName);
        if (i === -1) i = 0;
        if (!next.flatMap((c) => c.nodes).some((n) => n.id === nId)) {
          next[i].nodes.push({ id: nId, title: queued.title });
        }
        if (isHierarchy) return { ...prev, [property]: next };
        const updated: any = {
          ...prev,
          properties: { ...prev.properties, [property]: next },
        };
        // A generic link edit overrides the inherited value on this node.
        if (property !== "parts" && prev.inheritance?.[property]) {
          updated.inheritance = {
            ...prev.inheritance,
            [property]: { ...prev.inheritance[property], ref: null, title: "" },
          };
        }
        return updated;
      });

      pendingWrites.start(targetId, fieldKey);
      try {
        await Post("/nodes/hierarchy/cloning", {
          newNodeId: nId,
          title: queued.title,
          generalizationId: queued.id,
          targetNodeId: targetId,
          targetProperty: property,
          collectionName,
          sourceCollectionName: (queued as any).sourceCollection || "main",
          ...(appName ? { appName } : {}),
        });
        await Post("/triggerChroma", { nodeId: nId, update: true });
        const fresh = await fetchNode(targetId, true);
        setCurrentVisibleNode((prev: any) =>
          prev?.id === targetId && fresh ? fresh : prev,
        );
        await fetchNode(nId, true);
      } catch (error: any) {
        const fresh = await fetchNode(targetId, true);
        setCurrentVisibleNode((prev: any) =>
          prev?.id === targetId && fresh ? fresh : prev,
        );
        const reason =
          (typeof error === "string" ? error : error?.message) ||
          "Please try again.";
        setSnackbarMessage(`Failed to add specialization: ${reason}`);
        recordLogs({
          type: "error",
          error: JSON.stringify({
            name: error?.name,
            message: typeof error === "string" ? error : error?.message,
            stack: error?.stack,
          }),
          at: "saveNewSpecialization",
        });
      } finally {
        pendingWrites.end(targetId, fieldKey);
      }
      setLoadingIds((prev: Set<string>) => {
        const _prev = new Set(prev);
        _prev.delete(nId);
        return _prev;
      });
      setClonedNodesQueue((prev: any) => {
        const _prev = { ...prev };
        delete _prev[nId];
        return _prev;
      });
    } catch (error) {
      console.error(error);
    }
  };

  const cancelPendingPart = (queuedId: string) => {
    setEditableProperty((prev: ICollection[]) =>
      prev.map((collection) => ({
        ...collection,
        nodes: collection.nodes.filter((node) => node.id !== queuedId),
      })),
    );
    setAddedElements((prev: Set<string>) => {
      const updated = new Set(prev);
      updated.delete(queuedId);
      return updated;
    });
    setNewOnes((prev: Set<string>) => {
      const updated = new Set(prev);
      updated.delete(queuedId);
      return updated;
    });
    setClonedNodesQueue(
      (prev: {
        [nodeId: string]: { title: string; id: string; property: string };
      }) => {
        const updated = { ...prev };
        delete updated[queuedId];
        return updated;
      },
    );
  };

  const updatePendingPartTitle = (queuedId: string, title: string) => {
    setClonedNodesQueue(
      (prev: {
        [nodeId: string]: { title: string; id: string; property: string };
      }) => ({
        ...prev,
        [queuedId]: {
          ...prev[queuedId],
          title,
        },
      }),
    );
  };

  const logChange = (
    action: string,
    prevValue: any,
    newValue: any,
    nodeDoc: any,
    property: any,
  ) => {
    recordLogs({
      action,
      previousValue: prevValue,
      newValue,
      node: nodeDoc.id,
      property: property,
    });
  };
  const scrollToElement = (elementId: string) => {
    setTimeout(() => {
      const element = document.getElementById(`${elementId}-${property}`);
      if (element) {
        element.scrollIntoView({ behavior: "smooth", block: "center" });
        setGlowIds((prev: Set<string>) => {
          const _prev = new Set(prev);
          _prev.add(`${elementId}-${property}`);
          return _prev;
        });
      }
    }, 500);
    setTimeout(() => {
      setGlowIds((prev: Set<string>) => {
        const _prev = new Set(prev);
        _prev.delete(`${elementId}-${property}`);
        return _prev;
      });
    }, 2000);
  };

  const [savingPartIds, setSavingPartIds] = useState<Set<string>>(new Set());
  // Count of parts writes in flight — the viewers show the annotation spinner
  // while the endpoint recomputes the pair server-side.
  const [partsWriteCount, setPartsWriteCount] = useState(0);

  // Chain-only graph over the caches, for running the pure model ops
  // client-side (instant patches mirror what the endpoint will store).
  // `extraRoots` pulls in another node's chain too (a gen being referenced).
  const clientPartsGraph = useCallback(
    (extraRoots: string[] = []): PartsGraph => {
      const graph: PartsGraph = new Map();
      const walk = (start: string | null | undefined) => {
        let cursor = start;
        while (cursor && !graph.has(cursor)) {
          const doc =
            cursor === currentVisibleNode?.id
              ? currentVisibleNode
              : relatedNodes[cursor];
          if (!doc) break;
          const partsNode = toPartsNode(doc);
          graph.set(cursor, partsNode);
          cursor = partsNode.partsInheritance.source;
        }
      };
      walk(currentVisibleNode?.id);
      for (const root of extraRoots) walk(root);
      return graph;
    },
    [currentVisibleNode, relatedNodes],
  );

  // Delta edits on parts (remove/replace/sort): instant local state + the
  // matching endpoint. On failure it re-fetches so the UI never keeps an
  // unsaved change.
  const savePartsDelta = useCallback(
    async (
      endpoint: string,
      payload: Record<string, any>,
      instantParts: ICollection[],
      affectedIds: string[] = [],
      instantInheritance?: IPartsInheritance,
    ) => {
      const nodeId = currentVisibleNode?.id;
      if (!nodeId) return;
      setPartsWriteCount((c) => c + 1);
      if (affectedIds.length) {
        setSavingPartIds((prev) => new Set([...prev, ...affectedIds]));
      }
      setCurrentVisibleNode((prev: any) =>
        prev && prev.id === nodeId
          ? {
              ...prev,
              properties: { ...prev.properties, parts: instantParts },
              ...(instantInheritance
                ? { partsInheritance: instantInheritance }
                : {}),
            }
          : prev,
      );
      pendingWrites.start(nodeId, "properties.parts");
      pendingWrites.start(nodeId, "partsInheritance");
      let responseData: any = null;
      try {
        responseData = await Post(endpoint, {
          nodeId,
          ...payload,
          ...(appName ? { appName } : {}),
        });
      } catch (error: any) {
        const fresh = await fetchNode(nodeId, true);
        setCurrentVisibleNode((prev: any) =>
          prev?.id === nodeId && fresh ? fresh : prev,
        );
        const reason =
          (typeof error === "string" ? error : error?.message) ||
          "Please try again.";
        setSnackbarMessage(`Failed to update parts: ${reason}`);
      } finally {
        pendingWrites.end(nodeId, "properties.parts");
        pendingWrites.end(nodeId, "partsInheritance");
        setPartsWriteCount((c) => c - 1);
        if (affectedIds.length) {
          setSavingPartIds((prev) => {
            const next = new Set(prev);
            affectedIds.forEach((id) => next.delete(id));
            return next;
          });
        }
        // The freshness comparison skipped its runs while the write was
        // pending; a new identity makes it run once more now the gate is open.
        setCurrentVisibleNode((prev: any) =>
          prev && prev.id === nodeId
            ? {
                ...prev,
                ...(responseData?.inheritedPartsDetails
                  ? {
                      inheritedPartsDetails: responseData.inheritedPartsDetails,
                    }
                  : {}),
                ...(responseData?.resolvedParts
                  ? { resolvedParts: responseData.resolvedParts }
                  : {}),
              }
            : prev,
        );
      }
    },
    [
      currentVisibleNode,
      appName,
      setCurrentVisibleNode,
      fetchNode,
      setSnackbarMessage,
    ],
  );

  // The node's gen ids — break paths stamp each part's `via` from these.
  const nodeGenIds = useCallback(
    () =>
      (currentVisibleNode?.generalizations ?? []).flatMap((c: ICollection) =>
        (c.nodes ?? []).map((n) => n.id),
      ),
    [currentVisibleNode?.generalizations],
  );

  // Reorder of the RESOLVED view; the instant state runs the same classify
  // the endpoint does (local-entry moves re-anchor, source-order moves break).
  const sortParts = useCallback(
    async (
      orderedIds: string[],
      inheritedPartsDetails?: InheritedPartsDetail[] | null,
    ) => {
      if (!currentVisibleNode?.id) return;
      const genIds = nodeGenIds();
      const result = classifySort(
        currentVisibleNode.id,
        clientPartsGraph(genIds),
        orderedIds,
        genIds,
      );
      await savePartsDelta(
        "/nodes/parts/sort",
        {
          orderedIds,
          ...(inheritedPartsDetails ? { inheritedPartsDetails } : {}),
        },
        [{ collectionName: "main", nodes: result.parts }],
        [],
        result.breaks ? result.partsInheritance : undefined,
      );
    },
    [savePartsDelta, currentVisibleNode?.id, clientPartsGraph, nodeGenIds],
  );

  // Instant state via the pure model: a stored entry flips its flag, a
  // virtual part records an override in partsInheritance.
  const togglePartOptional = useCallback(
    async (partId: string, optional: boolean) => {
      if (!currentVisibleNode?.id) return;
      const result = applyToggleOptional(
        currentVisibleNode.id,
        clientPartsGraph(),
        partId,
        optional,
      );
      if (!result.changed) return;
      await savePartsDelta(
        "/nodes/parts/toggle-optional",
        { partId, optional },
        [{ collectionName: "main", nodes: result.parts }],
        [partId],
        result.partsInheritance,
      );
    },
    [currentVisibleNode?.id, clientPartsGraph, savePartsDelta],
  );

  // Switch which generalization a part is specifically inherited from. The
  // instant state mirrors the server: switching a source-provided part to
  // another gen BREAKS overall inheritance, so the user confirms first.
  const switchPartSource = useCallback(
    async (partId: string, genId: string) => {
      if (!currentVisibleNode?.id) return;
      const genIds = nodeGenIds();
      const result = applySwitchSource(
        currentVisibleNode.id,
        clientPartsGraph([genId, ...genIds]),
        partId,
        genId,
        genIds,
      );
      if (!result.changed) return;

      const oldSource = currentVisibleNode.partsInheritance?.source ?? null;
      if (oldSource && result.partsInheritance.source === null) {
        const sourceTitle =
          relatedNodes[oldSource]?.title || "its current source";
        const genTitle = relatedNodes[genId]?.title || "this generalization";
        const ok = await confirmIt(
          `Inherit this part from "${genTitle}"? This disconnects the node's overall parts inheritance from "${sourceTitle}". All parts stay and keep following the generalizations they are inherited from, but future part additions and reordering from "${sourceTitle}" will no longer apply.`,
          "Inherit",
          "Cancel",
        );
        if (!ok) return;
      }

      await savePartsDelta(
        "/nodes/parts/switch-source",
        { partId, genId },
        [{ collectionName: "main", nodes: result.parts }],
        [partId],
        result.partsInheritance,
      );
    },
    [
      currentVisibleNode,
      relatedNodes,
      clientPartsGraph,
      savePartsDelta,
      confirmIt,
      nodeGenIds,
    ],
  );

  /**
   * Attaches this node's overall parts inheritance to `sourceId` — repairing a
   * break, or moving to another generalization. The server hard-resets the list
   * (only owned parts survive) and refetch on success.
   */
  const reattachOverall = useCallback(
    async (sourceId: string) => {
      const nodeId = currentVisibleNode?.id;
      if (!nodeId || !sourceId) return;
      if (sourceId === (currentVisibleNode.partsInheritance?.source ?? "")) {
        return;
      }

      // The endpoint's same pure reset — names what's discarded and what's absorbed.
      const graph = clientPartsGraph([sourceId]);
      const before = resolveParts(nodeId, graph);
      const { parts, partsInheritance, absorbed } = convertToOverlay(
        nodeId,
        graph,
        sourceId,
      );
      const afterGraph: PartsGraph = new Map(graph);
      afterGraph.set(nodeId, { id: nodeId, parts, partsInheritance });
      const afterIds = new Set(
        resolveParts(nodeId, afterGraph).map((p) => p.id),
      );
      const discarded = before
        .filter((p) => !afterIds.has(p.id))
        .map((p) => p.title || relatedNodes[p.id]?.title || p.id);

      const sourceTitle =
        relatedNodes[sourceId]?.title || "this generalization";
      const ok = await confirmIt(
        <Box>
          <Typography variant="h6" sx={{ fontWeight: 600, mb: 1 }}>
            {`Inherit parts from "${sourceTitle}"?`}
          </Typography>
          <Typography
            variant="body2"
            color="text.secondary"
            sx={{ fontWeight: 400, lineHeight: 1.5 }}
          >
            {`This node's parts will be replaced by that generalization's, in the same order. Only parts owned by this node will be kept.`}
          </Typography>
          {discarded.length > 0 && (
            <Typography
              variant="body2"
              color="text.secondary"
              sx={{ fontWeight: 400, mt: 1.5, lineHeight: 1.5 }}
            >
              {`These parts will be removed: ${discarded.join(", ")}.`}
            </Typography>
          )}
          {absorbed.length > 0 && (
            <Typography
              variant="body2"
              color="text.secondary"
              sx={{ fontWeight: 400, mt: 1.5, lineHeight: 1.5 }}
            >
              {`These parts will become inherited from "${sourceTitle}" instead of owned here: ${absorbed
                .map(
                  (a) =>
                    relatedNodes[a.partId]?.title ||
                    before.find((p) => p.id === a.partId)?.title ||
                    a.partId,
                )
                .join(", ")}.`}
            </Typography>
          )}
        </Box>,
        "Inherit",
        "Cancel",
      );
      if (!ok) return;

      await savePartsDelta(
        "/nodes/parts/reattach",
        { sourceId },
        [{ collectionName: "main", nodes: parts }],
        [],
        partsInheritance,
      );
    },
    [
      currentVisibleNode,
      relatedNodes,
      clientPartsGraph,
      confirmIt,
      savePartsDelta,
    ],
  );

  const unlinkNodeRelation = async (
    currentNodeId: string,
    linkId: string,
    linkIndex: number,
    collectionIndex: number,
    fromModel: boolean = false,
  ) => {
    try {
      // Parts: instant state via the same pure model the endpoint runs — a
      // removal the source provides breaks and materializes the view.
      if (property === "parts") {
        if (!currentVisibleNode) return;
        const genIds = nodeGenIds();
        const { parts, partsInheritance } = applyRemove(
          currentVisibleNode.id,
          clientPartsGraph(genIds),
          [linkId],
          genIds,
        );
        await savePartsDelta(
          "/nodes/parts/remove",
          { removeIds: [linkId] },
          [{ collectionName: "main", nodes: parts }],
          [linkId],
          partsInheritance,
        );
        return;
      }
      if (
        fromModel ||
        (await confirmIt(
          `Are you sure you want remove this item the list?`,
          `Remove`,
          "Keep",
        ))
      ) {
        const nodeDoc = await getDoc(doc(collection(db, NODES), currentNodeId));
        if (nodeDoc.exists()) {
          const nodeData = nodeDoc.data() as any;

          const inheritedRef = nodeData.inheritance?.[property]?.ref;
          if (inheritedRef) {
            let inheritedNode: INode | null =
              relatedNodes[inheritedRef] ?? null;
            if (!inheritedNode) {
              inheritedNode = await fetchNode(inheritedRef);
            }
            if (inheritedNode?.properties?.[property]) {
              nodeData.properties[property] = JSON.parse(
                JSON.stringify(inheritedNode.properties[property]),
              );
            }
          }
          const previousValue = JSON.parse(
            JSON.stringify(nodeData.properties[property]),
          );

          if (
            linkIndex !== -1 &&
            Array.isArray(nodeData.properties[property]) &&
            nodeData.propertyType[property] !== "string" &&
            nodeData.propertyType[property] !== "string-array"
          ) {
            nodeData.properties[property][collectionIndex].nodes.splice(
              linkIndex,
              1,
            );
          }

          let shouldBeRemovedFromParent = false;

          if (Array.isArray(nodeData.properties[property])) {
            const stillExists = nodeData.properties[property].some(
              (col: any) =>
                Array.isArray(col.nodes) &&
                col.nodes.some((n: { id: string }) => n.id === linkId),
            );
            shouldBeRemovedFromParent = !stillExists;
          } else {
            shouldBeRemovedFromParent = true;
          }

          if (shouldBeRemovedFromParent) {
            unlinkPropertyOf(db, property, currentVisibleNode?.id, linkId);
          }

          const propertyUpdateObject: any = {
            [`properties.${property}`]: nodeData.properties[property],
          };

          await updateDoc(nodeDoc.ref, propertyUpdateObject);

          const inheritanceEntry = nodeData.inheritance?.[property];
          if (property !== "isPartOf" || inheritanceEntry) {
            const reference = inheritanceEntry?.ref ?? null;
            let updateObject: any = {
              [`inheritance.${property}.ref`]: null,
              [`inheritance.${property}.title`]: "",
            };
            let referenceNode = null;
            if (reference) {
              referenceNode = relatedNodes[reference];
              if (!referenceNode) {
                referenceNode = await fetchNode(reference);
              }
            }

            if (
              referenceNode &&
              referenceNode.textValue &&
              referenceNode.textValue.hasOwnProperty(property) &&
              Array.isArray(nodeData.properties[property]) &&
              nodeData.propertyType[property] !== "string" &&
              nodeData.propertyType[property] !== "string-array"
            ) {
              const links = nodeData.properties[property].flatMap(
                (c: any) => c.relatedNodes,
              );
              if (property === "isPartOf") {
                updatePartsAndPartsOf(
                  links,
                  {
                    id: currentVisibleNode?.id,
                    title: currentVisibleNode?.title ?? "",
                  },
                  "isPartOf",
                  db,
                  relatedNodes,
                );
              } else {
                updatePropertyOf(
                  links,
                  { id: currentVisibleNode?.id },
                  property,
                  relatedNodes,
                  db,
                );
              }
              updateObject = {
                ...updateObject,
                [`textValue.${property}`]: referenceNode.textValue[property],
              };
            }
            await updateDoc(nodeDoc.ref, updateObject);

            await updateInheritance({
              nodeId: nodeDoc.id,
              updatedProperties: [property],
              db,
            });
          }
          saveNewChangeLog(db, {
            nodeId: currentVisibleNode?.id,
            modifiedBy: user?.uname || "",
            modifiedProperty: property,
            previousValue,
            newValue: nodeData.properties[property],
            modifiedAt: new Date(),
            changeType: "remove element",
            fullNode: currentVisibleNode,
            ...(appName ? { appName } : {}),
          });
          recordLogs({
            action: "unlinked a node",
            property,
            unlinked: linkId,
            node: nodeDoc.id,
          });

          if (currentVisibleNode?.id) {
            // Optimistic update: Property links don't affect tree structure
            // but trigger a refresh for consistency
            if (onInstantTreeUpdate) {
              onInstantTreeUpdate((tree) => [...tree]);
            }
          }
        }
      }
    } catch (error) {
      console.error(error);
      await confirmIt(
        `There is an issue with unlinking the node, please try again.`,
        `Ok`,
        "",
      );
    }
  };

  // Appends a part. With `genId` it is inherited specifically through that
  // generalization otherwise the server decides inherited or owned.
  const addParts = async (partId: string, genId?: string) => {
    try {
      const source = currentVisibleNode?.properties?.parts;
      const newParts: ICollection[] =
        Array.isArray(source) && source.length
          ? JSON.parse(JSON.stringify(source))
          : [{ collectionName: "main", nodes: [] }];
      // Present = in the RESOLVED view (virtual parts have no stored entry).
      if (resolvedParts.some((n: ILinkNode) => n.id === partId)) return;
      const node: ILinkNode = {
        id: partId,
        title: relatedNodes[partId]?.title ?? "",
      };
      if (genId) {
        // The gen's own view is resolved too — the part may be virtual on it.
        const genPart = makeResolvedOf(relatedNodes)(genId).find(
          (n: ILinkNode) => n.id === partId,
        );
        node.inheritedFrom = genPart?.inheritedFrom || genId;
        // Record the picked gen when it relays the copy, so edits AT it follow.
        if (node.inheritedFrom !== genId) node.via = genId;
        if (!node.title) node.title = genPart?.title ?? "";
      } else {
        // A plain add of a part some generalization provides inherits from the
        // first providing gen instead of taking ownership (mirrors the server).
        const providers = providersOf(
          partId,
          makeResolvedOf(relatedNodes),
          nodeGenIds(),
        );
        const first = providers[0];
        if (first) {
          node.inheritedFrom = first.owner;
          if (first.owner !== first.genId) node.via = first.genId;
          if (providers.length >= 2) {
            const genTitle =
              relatedNodes[first.genId]?.title || "the first generalization";
            void confirmIt(
              `"${node.title || "This part"}" is provided by ${providers.length} of this node's generalizations, so it was added as inherited from the first one, "${genTitle}". You can pick a different generalization with the part's "Inherited from" selector.`,
              "OK",
              "",
            );
          }
        }
      }
      newParts[0].nodes.push(node);
      await savePartsDelta(
        "/nodes/parts/add",
        { partIds: [partId], ...(genId ? { genId } : {}) },
        newParts,
        [partId],
      );
    } catch (error) {
      console.error(error);
    }
  };

  const linkNodeRelation = async ({
    currentNodeId,
    partId,
  }: {
    currentNodeId: string;
    partId: string;
  }) => {
    await addParts(partId);
  };
  const replaceWith = useCallback(
    async (oldPartId: string, newPartId: string) => {
      try {
        if (property !== "parts") return;
        if (!currentVisibleNode?.id || !user?.uname) return;
        if (!oldPartId || !newPartId || oldPartId === newPartId) return;

        // Instant state via the same pure model the endpoint runs (see applyReplace).
        const genIds = nodeGenIds();
        const graph = clientPartsGraph(genIds);
        const { parts, partsInheritance, replaced } = applyReplace(
          currentVisibleNode.id,
          graph,
          oldPartId,
          { id: newPartId, title: relatedNodes[newPartId]?.title || "" },
          genIds,
        );
        if (!replaced) return;

        // Several gens provide the replacement: inform which one it follows.
        const providers = providersOf(
          newPartId,
          (id) => resolveParts(id, graph),
          genIds,
        );
        if (providers.length >= 2) {
          const genTitle =
            relatedNodes[providers[0].genId]?.title ||
            "the first generalization";
          void confirmIt(
            `"${relatedNodes[newPartId]?.title || "The replacement"}" is provided by ${providers.length} of this node's generalizations, so it now inherits from the first one, "${genTitle}". You can pick a different generalization with the part's "Inherited from" selector.`,
            "OK",
            "",
          );
        }

        await savePartsDelta(
          "/nodes/parts/replace",
          { fromId: oldPartId, toId: newPartId },
          [{ collectionName: "main", nodes: parts }],
          [oldPartId, newPartId],
          partsInheritance,
        );

        recordLogs({
          action: "replace part",
          field: "parts",
          oldPartId,
          newPartId,
          nodeId: currentVisibleNode.id,
        });
      } catch (error: any) {
        console.error(error);
        recordLogs({
          type: "error",
          error: JSON.stringify({
            name: error?.name,
            message: error?.message,
            stack: error?.stack,
          }),
        });
      }
    },
    [
      currentVisibleNode,
      relatedNodes,
      property,
      user,
      savePartsDelta,
      clientPartsGraph,
      nodeGenIds,
      confirmIt,
    ],
  );

  if (
    (currentImprovement &&
      !currentImprovement.implemented &&
      !currentImprovement?.newNode &&
      currentImprovement.modifiedProperty === property) ||
    (selectedDiffNode?.modifiedProperty === property &&
      selectedDiffNode.changeType !== "edit collection")
  ) {
    return (
      <Paper
        id={`property-${property}`}
        elevation={9}
        sx={{
          borderRadius: property !== "context" ? "30px" : "",
          borderBottomRightRadius: "18px",
          borderBottomLeftRadius: "18px",
          width: "100%",
          minHeight: "150px",
          maxHeight: "100%",
          overflow: "hidden",
          position: "relative",
          display: "flex",
          flexDirection: "column",
          overflowX: "hidden",
          overflowY: "hidden",
          "&::-webkit-scrollbar": {
            display: "none",
          },
          border:
            selectedProperty === property && !selectedCollection
              ? "2px solid green"
              : "2px solid orange",
        }}
      >
        <VisualizeTheProperty
          currentImprovement={selectedDiffNode || currentImprovement}
          property={property}
          getTitle={getTitle}
          nodes={relatedNodes}
        />
      </Paper>
    );
  }

  return (
    // <Slide direction="up" in={true} mountOnEnter unmountOnExit timeout={500}></Slide>
    <Paper
      id={`property-${property}`}
      elevation={9}
      sx={{
        borderRadius: property !== "context" ? "30px" : "",
        borderBottomRightRadius: "18px",
        borderBottomLeftRadius: "18px",
        minWidth: isMobile ? "100%" : "500px",
        width: "100%",
        minHeight: "120px",
        maxHeight: "100%",
        overflow: "hidden",
        position: "relative",
        display: "flex",
        flexDirection: "column",
        overflowX: "hidden",
        overflowY: "hidden",
        "&::-webkit-scrollbar": {
          display: "none",
        },
        border:
          selectedProperty === property && !selectedCollection
            ? "2px solid green"
            : "",
      }}
    >
      <Box>
        <Box
          sx={{
            display: "flex",
            alignItems: "center",
            background: (theme: any) =>
              theme.palette.mode === "dark" ? "#242425" : "#d0d5dd",
            p: 3,
            gap: "14px",

            backgroundColor:
              selectedDiffNode &&
              selectedDiffNode.changeType === "add property" &&
              selectedDiffNode.changeDetails.addedProperty === property
                ? "green"
                : "",
          }}
        >
          <Box
            sx={{
              display: "flex",
              alignItems: "center",
              gap: 1,
              flex: 1,
              minWidth: 0,
            }}
          >
            {editProperty === property && modifyProperty ? (
              <EditProperty
                value={newPropertyValue}
                onChange={setNewPropertyValue}
                onSave={() => {
                  modifyProperty({
                    newValue: newPropertyValue,
                    previousValue: property,
                  });
                  setEditProperty("");
                  setNewPropertyValue("");
                }}
                onCancel={() => {
                  setEditProperty("");
                  setNewPropertyValue("");
                }}
                property={property}
              />
            ) : (
              <Tooltip title={getTooltipHelper(lowercaseFirstLetter(property))}>
                <Box
                  sx={{
                    position: "relative",
                    display: "inline-block",
                    pl: "1px",
                    "&:hover":
                      enableEdit && modifyProperty
                        ? {
                            border: "2px solid orange",
                            borderRadius: "15px",
                            pr: "15px",
                            cursor: "pointer",
                            backgroundColor: "gray",
                          }
                        : {},
                    "&:hover .edit-icon":
                      enableEdit && modifyProperty
                        ? {
                            display: "block",
                          }
                        : {},
                  }}
                  onClick={() => {
                    if (enableEdit && modifyProperty) {
                      setEditProperty(property);
                      setNewPropertyValue(property);
                    }
                  }}
                >
                  <Typography
                    sx={{
                      fontSize: "20px",
                      fontWeight: 500,
                      fontFamily: "Roboto, sans-serif",
                      padding: "4px",
                    }}
                  >
                    {isONetView
                      ? "O*NET Activities"
                      : capitalizeFirstLetter(
                          DISPLAY[property] ? DISPLAY[property] : property,
                        )}
                  </Typography>
                  <EditIcon
                    className="edit-icon"
                    sx={{
                      position: "absolute",
                      top: "-8px",
                      right: "-8px",
                      color: "orange",
                      backgroundColor: "white",
                      borderRadius: "50%",
                      fontSize: "16px",
                      display: "none",
                    }}
                  />
                </Box>
              </Tooltip>
            )}
            {!!currentVisibleNode.inheritance?.[property] &&
              property !== "parts" &&
              property !== "generalizations" &&
              property !== "specializations" &&
              property !== "isPartOf" &&
              !currentVisibleNode.unclassified && (
                <PartInheritanceModeButton
                  value={
                    (currentVisibleNode.inheritance[property]
                      .inheritanceType as InheritanceMode) ||
                    "inheritUnlessAlreadyOverRidden"
                  }
                  disabled={!enableEdit || locked}
                  onChange={(mode) => {
                    void setPropertyInheritanceMode({
                      nodeId: currentVisibleNode.id,
                      property,
                      mode,
                      nodes: relatedNodes,
                      fetchNode,
                    });
                  }}
                />
              )}
            {(property === "generalizations" ||
              property === "specializations" ||
              property === "isPartOf" ||
              property === "parts") && (
              <PropertyContributors
                currentVisibleNode={currentVisibleNode}
                property={property}
                sx={{ ml: "auto", pl: "12px", flexShrink: 0 }}
              />
            )}
          </Box>

          {selectedProperty === property &&
            !selectedCollection &&
            property !== "parts" && (
              <Box
                sx={{
                  display: "flex",
                  pt: 0,
                  ml: "auto",
                  gap: "14px",
                }}
              >
                <Tooltip title={"Close Editing"}>
                  <IconButton
                    onClick={handleCloseAddLinksModel}
                    sx={{ borderRadius: "25px", backgroundColor: "red" }}
                  >
                    <CloseIcon sx={{ color: "white" }} />
                  </IconButton>
                </Tooltip>
              </Box>
            )}
          {(!currentVisibleNode.unclassified ||
            property === "specializations") &&
            (selectedProperty !== property || property === "parts") &&
            !selectedDiffNode &&
            !currentImprovement &&
            property !== "isPartOf" && (
              <Box
                sx={{
                  ml: "auto",
                  display: "flex",
                  alignItems: "center",
                  gap: "14px",
                  flexShrink: 0,
                }}
              >
                {property !== "generalizations" &&
                  property !== "specializations" &&
                  property !== "isPartOf" &&
                  property !== "parts" && (
                    <PropertyContributors
                      currentVisibleNode={currentVisibleNode}
                      property={property}
                    />
                  )}
                {property === "specializations" && !locked && (
                  <Button
                    onClick={() => {
                      setOpenAddCollection(true);
                    }}
                    sx={{
                      borderRadius: "18px",
                      backgroundColor: BUTTON_COLOR,
                      display: !enableEdit ? "none" : "block",
                    }}
                    variant="outlined"
                  >
                    Add Collection
                  </Button>
                )}
                {property !== "isPartOf" &&
                  property !== "parts" &&
                  property !== "specializations" &&
                  property !== "generalizations" &&
                  deleteProperty && (
                    <Tooltip title={"Delete property"} placement="top">
                      <Button
                        variant="outlined"
                        color="error"
                        sx={{ borderRadius: "25px" }}
                        onClick={() => {
                          deleteProperty(property);
                        }}
                      >
                        Delete Property
                      </Button>
                    </Tooltip>
                  )}
                {property !== "specializations" && property !== "parts" && (
                  <Tooltip
                    title={`Edit ${capitalizeFirstLetter(
                      DISPLAY[property] || property,
                    )}`}
                    placement="top"
                  >
                    <Button
                      onClick={() => editStructuredProperty(property)}
                      aria-label={`Edit ${capitalizeFirstLetter(
                        DISPLAY[property] || property,
                      )}`}
                      sx={{
                        borderRadius: "18px",
                        px: "18px",
                        whiteSpace: "nowrap",
                        fontWeight: 600,
                        backgroundColor: BUTTON_COLOR,
                        color:
                          theme.palette.mode === "dark" ? "#ffb74d" : "#b45309",
                        borderColor:
                          theme.palette.mode === "dark" ? "#ffb74d" : "#b45309",
                        ":hover": {
                          backgroundColor:
                            theme.palette.mode === "light"
                              ? "#f0f0f0"
                              : "rgba(255, 183, 77, 0.16)",
                          borderColor:
                            theme.palette.mode === "dark"
                              ? "#ffcc80"
                              : "#92400e",
                        },
                        display: !enableEdit ? "none" : "block",
                      }}
                      variant="outlined"
                    >
                      Edit
                    </Button>
                  </Tooltip>
                )}
                {property !== "generalizations" &&
                  property !== "specializations" &&
                  property !== "isPartOf" &&
                  !currentVisibleNode.unclassified && (
                    <SelectInheritance
                      currentVisibleNode={currentVisibleNode}
                      property={property}
                      nodes={relatedNodes}
                      enableEdit={enableEdit}
                      {...(property === "parts"
                        ? {
                            value:
                              currentVisibleNode.partsInheritance?.source ?? "",
                            onChange: reattachOverall,
                          }
                        : {})}
                    />
                  )}
                {(property === "parts"
                  ? !!currentVisibleNode.partsInheritance?.source
                  : !!currentVisibleNode.inheritance[property]?.ref) &&
                  !enableEdit && (
                    <Typography
                      sx={{ fontSize: "14px", ml: "9px", color: "gray" }}
                    >
                      {'(Inherited from "'}
                      {property === "parts"
                        ? relatedNodes[
                            currentVisibleNode.partsInheritance!.source!
                          ]?.title || ""
                        : relatedNodes[
                            currentVisibleNode.inheritance[property].ref!
                          ]?.title ||
                          currentVisibleNode.inheritance[property].title ||
                          ""}
                      {'")'}
                    </Typography>
                  )}
              </Box>
            )}
        </Box>
        {isReParenting && (
          <Box
            sx={{
              display: "flex",
              alignItems: "center",
              gap: "10px",
              p: "12px",
            }}
          >
            <SyncedSpinner size={18} />
            <Typography
              sx={{
                fontSize: "14px",
                fontStyle: "italic",
                color: "text.secondary",
              }}
            >
              {`Moving under "${reParentRootName}"…`}
            </Typography>
          </Box>
        )}
        {!isReParenting &&
          (property !== "parts" || !enableEdit) &&
          currentVisibleNode.propertyType[property] !== "string-array" && (
            <CollectionStructure
              locked={locked}
              selectedDiffNode={selectedDiffNode}
              currentImprovement={currentImprovement}
              property={property}
              propertyValue={
                selectedProperty === property
                  ? (editableProperty ?? [])
                  : (propertyValue ?? [])
              }
              setEditableProperty={setEditableProperty}
              getCategoryStyle={getCategoryStyle}
              navigateToNode={navigateToNode}
              setSnackbarMessage={setSnackbarMessage}
              currentVisibleNode={currentVisibleNode}
              setCurrentVisibleNode={setCurrentVisibleNode}
              nodes={relatedNodes}
              fetchNode={fetchNode}
              unlinkVisible={unlinkVisible}
              editStructuredProperty={editStructuredProperty}
              confirmIt={confirmIt}
              logChange={logChange}
              cloneNode={cloneNode}
              openAddCollection={openAddCollection}
              setOpenAddCollection={setOpenAddCollection}
              unlinkElement={unlinkElement}
              selectedProperty={selectedProperty}
              clonedNodesQueue={clonedNodesQueue}
              model={!!selectedProperty}
              glowIds={glowIds}
              scrollToElement={scrollToElement}
              selectedCollection={selectedCollection}
              handleCloseAddLinksModel={handleCloseAddLinksModel}
              addedElements={addedElements}
              removedElements={removedElements}
              setSearchValue={setSearchValue}
              searchValue={searchValue}
              searchResultsForSelection={searchResultsForSelection}
              checkedItems={
                new Set(propertyValue.flatMap((c) => c.nodes).map((c) => c.id))
              }
              setCheckedItems={setCheckedItems}
              setCheckedItemsCopy={setCheckedItemsCopy}
              checkedItemsCopy={checkedItemsCopy}
              handleCloning={handleCloning}
              user={user}
              selectFromTree={selectFromTree}
              expandedNodes={expandedNodes}
              setExpandedNodes={setExpandedNodes}
              handleToggle={handleToggle}
              getPath={getPath}
              handleSaveLinkChanges={handleSaveLinkChanges}
              checkDuplicateTitle={checkDuplicateTitle}
              cloning={cloning}
              setClonedNodesQueue={setClonedNodesQueue}
              newOnes={newOnes}
              setNewOnes={setNewOnes}
              loadingIds={loadingIds}
              saveNewSpecialization={saveNewSpecialization}
              cancelPendingClone={cancelPendingPart}
              setLoadingIds={setLoadingIds}
              editableProperty={editableProperty}
              onGetPropertyValue={onGetPropertyValue}
              setRemovedElements={setRemovedElements}
              setAddedElements={setAddedElements}
              addACloneNodeQueue={addACloneNodeQueue}
              appName={appName}
              enableEdit={enableEdit}
              handleLoadMore={handleLoadMore}
              loadingStates={loadingStates}
              unlinkNodeRelation={unlinkNodeRelation}
              linkNodeRelation={linkNodeRelation}
              onInstantTreeUpdate={onInstantTreeUpdate}
            />
          )}
        {property === "parts" &&
          displayOptional &&
          !enableEdit &&
          showTopOptionalLegend && (
            <InheritedPartsLegend
              sx={{ ml: 2 }}
              legendItems={[
                { symbol: OPTIONAL_PART_SYMBOL, description: "Optional" },
              ]}
            />
          )}
        {property === "parts" && !selectedDiffNode && !currentImprovement && (
          <PartViewer
            enableEdit={enableEdit}
            property={property}
            getAllGeneralizations={getAllGeneralizations}
            currentVisibleNode={currentVisibleNode}
            resolvedParts={resolvedParts}
            resolvedPartsLoading={resolvedPartsLoading}
            partsWriting={partsWriteCount > 0}
            relatedNodes={relatedNodes}
            fetchNode={fetchNode}
            addNodesToCache={addNodesToCache}
            linkNodeRelation={linkNodeRelation}
            unlinkNodeRelation={unlinkNodeRelation}
            sortParts={sortParts}
            switchPartSource={switchPartSource}
            addPartFromGen={addParts}
            togglePartOptional={togglePartOptional}
            savingPartIds={savingPartIds}
            user={user}
            navigateToNode={navigateToNode}
            replaceWith={replaceWith}
            appName={appName}
            getGeneralizationParts={getGeneralizationParts}
            clonedNodesQueue={clonedNodesQueue}
            saveNewSpecialization={saveNewSpecialization}
            cancelPendingPart={cancelPendingPart}
            updatePendingPartTitle={updatePendingPartTitle}
            onDisplayDetailsChange={(isExpanded) =>
              setShowTopOptionalLegend(!isExpanded)
            }
          />
        )}
      </Box>
      {property === "parts" && enableEdit && selectedProperty !== property && (
        <Button
          sx={{
            borderRadius: "25px",
            border: "1px solid",
            m: "0px 5px 5px 5px",
            mt: "auto",
          }}
          onClick={() => {
            editStructuredProperty(property);
          }}
        >
          {" "}
          <AddIcon
            sx={{
              mr: "5px",
            }}
          />
          Add new Part
        </Button>
      )}
      {handleCloseAddLinksModel &&
        selectedProperty === property &&
        !selectedCollection && (
          <StructuredPropertySelector
            currentVisibleNode={currentVisibleNode}
            relatedNodes={relatedNodes}
            fetchNode={fetchNode}
            handleCloseAddLinksModel={handleCloseAddLinksModel}
            selectedProperty={selectedProperty}
            setSearchValue={setSearchValue}
            searchValue={searchValue}
            searchResultsForSelection={searchResultsForSelection}
            checkedItems={
              new Set(propertyValue.flatMap((c) => c.nodes).map((c) => c.id))
            }
            setCheckedItems={setCheckedItems}
            setCheckedItemsCopy={setCheckedItemsCopy}
            checkedItemsCopy={checkedItemsCopy}
            handleCloning={handleCloning}
            user={user}
            selectFromTree={selectFromTree}
            expandedNodes={expandedNodes}
            setExpandedNodes={setExpandedNodes}
            handleToggle={handleToggle}
            getPath={getPath}
            handleSaveLinkChanges={handleSaveLinkChanges}
            checkDuplicateTitle={checkDuplicateTitle}
            cloning={cloning}
            addACloneNodeQueue={addACloneNodeQueue}
            setClonedNodesQueue={setClonedNodesQueue}
            clonedNodesQueue={clonedNodesQueue}
            newOnes={newOnes}
            setNewOnes={setNewOnes}
            loadingIds={loadingIds}
            saveNewSpecialization={saveNewSpecialization}
            setLoadingIds={setLoadingIds}
            editableProperty={editableProperty}
            setEditableProperty={setEditableProperty}
            locked={locked}
            selectedDiffNode={selectedDiffNode}
            confirmIt={confirmIt}
            currentImprovement={currentImprovement}
            onGetPropertyValue={onGetPropertyValue}
            setCurrentVisibleNode={setCurrentVisibleNode}
            removedElements={removedElements}
            addedElements={addedElements}
            setRemovedElements={setRemovedElements}
            setAddedElements={setAddedElements}
            scrollToElement={scrollToElement}
            selectedCollection={selectedCollection}
            appName={appName}
            inheritanceDetails={inheritanceDetails}
            linkNodeRelation={linkNodeRelation}
            unlinkNodeRelation={unlinkNodeRelation}
          />
        )}
      {/* {selectedProperty !== property && (
        <CommentsSection
          handleCloseAddLinksModel={handleCloseAddLinksModel}
          property={property}
          onGetPropertyValue={onGetPropertyValue}
          showComments={showComments}
          setShowComments={setShowComments}
        />
      )} */}
    </Paper>
    // </Slide>
  );
};

export default StructuredProperty;
