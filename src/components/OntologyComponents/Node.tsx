/* ## Overview

The `Node` component is a complex React component that interacts with a Firestore database to manage a hierarchical structure of nodes. It allows users to view and edit nodes, add and remove specializations, clone nodes, and handle inheritance of properties between nodes. The component also supports drag-and-drop functionality for reordering nodes within the hierarchy.

## Features

- **Viewing and Editing Nodes**: Display node information such as title and description, and allow users to edit these fields if they have the appropriate permissions.
- **specializations Management**: Add new specializations to nodes, select existing ones, and clone specializations for reuse.
- **Inheritance Handling**: Manage inherited properties from parent nodes to ensure consistency across the hierarchy.
- **Drag-and-Drop Sorting**: Reorder nodes within a category using a drag-and-drop interface.
- **Collection Management**: Add, edit, and delete categories within a node.
- **Locking Mechanism**: Implement a locking system to prevent concurrent editing conflicts.
- **Deletion of Nodes**: Safely remove nodes from the hierarchy with confirmation prompts.
- **Logging**: Record user actions for auditing and tracking changes.

## Props

- `currentVisibleNode`: The node currently being viewed or edited.
- `setCurrentVisibleNode`: Function to update the currently visible node.
- `saveChildNode`: Function to save a child node.
- `setSnackbarMessage`: Function to display a message to the user.
- `updateUserDoc`: Function to update the user document with the current node path.
- `mainSpecializations`: Object containing main specializations for the node.
- `nodes`: Array of all nodes.
- `addNewNode`: Function to add a new node to the database.
- `ontologyPath`: Array representing the current path in the node hierarchy.
- `editNode`: ID of the node being edited.
- `setEditOntology`: Function to set the ID of the node being edited.
- `lockedNodeFields`: Object containing information about which fields are locked for editing.
- `recordLogs`: Function to record user actions.
- `updateInheritance`: Function to update inheritance information for a node.

## Internal State

- `open`: Boolean state to control the visibility of the dialog for selecting specializations.
- `openAddCategory`: Boolean state to control the visibility of the dialog for adding a new category.
- `newCategory`: State to hold the name of the new category being added.
- `type`: State to hold the type of node or category being managed.
- `selectedCategory`: State to hold the currently selected category.
- `checkedSpecializations`: State to hold the IDs of selected specializations.
- `editCategory`: State to hold the category being edited.

## Functions

- `capitalizeFirstLetter`: Capitalizes the first letter of a word.
- `checkSpecialization`: Toggles the selection of a specialization.
- `cloneNode`: Clones a node and its properties.
- `getInheritance`: Retrieves inheritance information for specified fields.
- `addNewSpecialisation`: Adds a new specialization to a node.
- `showList`: Displays a list of specializations or categories for selection.
- `handleCloning`: Handles the cloning of a node.
- `handleSave`: Saves changes made to specializations or categories.
- `addCatgory`: Adds a new category to a node.
- `getCurrentSpecializations`: Retrieves the current specializations for a node.
- `handleNewSpecialization`: Handles the creation of a new specialization.
- `handleEditCategory`: Handles the editing of a category.
- `deleteCategory`: Deletes a category from a node.
- `addLock`: Adds or removes a lock on a node field.
- `handleSorting`: Handles the sorting of nodes within categories.
- `removeSubOntology`: Removes a child node from a node.
- `deleteNode`: Handles the deletion of a child node.
- `TreeViewSimplifiedForSelecting`: Renders a simplified tree view for selecting specializations.

## Usage

The `Node` component is intended to be used within an application that requires a hierarchical structure of nodes, such as an ontology management system. It should be connected to a Firestore database and requires a set of functions and state management to interact with the database and handle user actions.

## Notes

- The component relies on several external hooks and components, such as `useConfirmDialog` and `ChildNode`, which are not included in the provided code snippet.
- The `LOCKS` and `NODES` constants are assumed to be Firestore collection names.
- The `DESIGN_SYSTEM_COLORS` constant is used for styling purposes and should be defined elsewhere in the application.
- The component is designed to work with a specific data structure and may require adaptation for different use cases.

This documentation provides a high-level overview of the `Node` component and its capabilities. For detailed implementation and integration, refer to the source code and the specific application context in which the component is used.*/
import {
  Link,
  Paper,
  Stack,
  Typography,
  useMediaQuery,
  useTheme,
  Skeleton,
} from "@mui/material";
import { Box } from "@mui/system";
import DeleteForeverIcon from "@mui/icons-material/DeleteForever";
import {
  collection,
  doc,
  getDoc,
  getFirestore,
  setDoc,
  updateDoc,
} from "firebase/firestore";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import Text from "./Text";
import useConfirmDialog from "@components/lib/hooks/useConfirmDialog";
import {
  ICollection,
  InheritedPartsDetail,
  INode,
  INodeTypes,
  MainSpecializations,
} from "@components/types/INode";
import { NODES, NODES_LOGS } from "@components/lib/firestoreClient/collections";
import NodeBody from "../NodBody/NodeBody";
import NodeCompass, { compassONetKey } from "../NodBody/NodeCompass";
import { useBackHistory } from "../NodBody/useBackHistory";

import {
  generateUniqueTitle,
  getPropertyValue,
  getTitle,
} from "@components/lib/utils/string.utils";
import {
  checkIfCanDeleteANode,
  createNewNode,
  generateInheritance,
  recordLogs,
  updateLinksForInheritance,
  removeIsPartOf,
  saveNewChangeLog,
  unlinkPropertyOf,
  updateInheritance,
  updatePartsAndPartsOf,
  updatePropertyOf,
  updateSpecializations,
  updateLinksForInheritanceSpecializations,
  updateLinks,
  clearNodeNotifications,
} from "@components/lib/utils/helpers";

import StructuredProperty from "../StructuredProperty/StructuredProperty";
import { NodeChange } from "@components/types/INode";
import { User } from "@components/types/IAuth";
import { getStorage } from "firebase/storage";
import NodeActivityFlow from "../NodBody/NodeActivityFlow";
import { development } from "@components/lib/CONSTANTS";
import { Post } from "@components/lib/utils/Post";
import { pendingWrites } from "@components/lib/utils/pendingWrites";
import ChipsProperty from "../StructuredProperty/ChipsProperty";
import {
  addLinkToNode,
  removeLinkFromNode,
} from "@components/lib/utils/instantTreeUpdate";
import { triggerUpdateDerivedPaths } from "@components/lib/utils/triggerUpdateDerivedPaths";
import ProposalReview from "../Review/ProposalReview";
import SkillFlowcharts from "../Review/SkillFlowcharts";
import {
  SkillProposal,
  textList,
} from "@components/lib/review/skillFlowchart";
import { useReviewMode } from "../Review/ReviewModeContext";

type INodeProps = {
  currentVisibleNode: INode;
  setCurrentVisibleNode: (
    node: INode | ((prev: INode | null) => INode | null),
  ) => void;
  setSnackbarMessage: (message: string) => void;
  user: User;
  mainSpecializations: MainSpecializations;
  relatedNodes: { [id: string]: INode };
  fetchNode: (nodeId: string, force?: boolean) => Promise<INode | null>;
  addNodesToCache: (
    nodes: { [id: string]: INode },
    parentNodeId?: string,
  ) => void;
  navigateToNode: (nodeId: string) => void;
  eachOntologyPath: { [key: string]: any };
  searchWithFuse: (query: string, nodeType?: INodeTypes) => INode[];
  locked: boolean;
  selectedDiffNode: NodeChange | null;
  displaySidebar: Function;
  activeSidebar: any;
  currentImprovement: any;
  setRelatedNodes: any;
  checkedItems: any;
  setCheckedItems: any;
  checkedItemsCopy: any;
  setCheckedItemsCopy: any;
  searchValue: any;
  setSearchValue: any;
  clonedNodesQueue: any;
  setClonedNodesQueue: any;
  newOnes: any;
  setNewOnes: any;
  loadingIds: any;
  setLoadingIds: any;
  selectedProperty: any;
  setSelectedProperty: any;
  removedElements: any;
  setRemovedElements: any;
  addedElements: any;
  setAddedElements: any;
  handleCloseAddLinksModel: any;
  setSelectedCollection: any;
  selectedCollection: string;
  appName?: string;
  enableEdit: any;
  setEnableEdit: any;
  editableProperty: any;
  setEditableProperty: any;
  nodesWithComments: Set<string>;
  onInstantTreeUpdate?: (updateFn: (treeData: any[]) => any[]) => void;
  onOpenInNavigator?: (
    nodeId: string,
    view?: "compass" | "sunburst"
  ) => void;
  isLoadingNodeDetails?: boolean;
  // Public-link visitors: view only — no editing, locking, chat or history.
  readOnly?: boolean;
};

// Skeleton loader component for node content
const NodeLoadingSkeleton = ({ width }: { width: number }) => {
  return (
    <Box sx={{ width: "100%", mb: "90px" }}>
      {/* Title Skeleton */}
      <Paper
        elevation={9}
        sx={{
          borderTopLeftRadius: 0,
          borderTopRightRadius: 0,
          borderBottomLeftRadius: "20px",
          borderBottomRightRadius: "20px",
          width: "100%",
          mb: "15px",
        }}
      >
        <Box
          sx={{
            p: 3,
            pb: 1.5,
          }}
        >
          <Skeleton variant="text" width="50%" height={50} />
        </Box>
        <Box sx={{ p: 3, pt: 0 }}>
          <Skeleton
            variant="rectangular"
            width="100%"
            height={40}
            sx={{ borderRadius: "8px" }}
          />
        </Box>
      </Paper>

      {/* Description Skeleton */}
      <Paper
        elevation={9}
        sx={{
          borderRadius: "20px",
          width: "100%",
          mb: 2,
        }}
      >
        <Box
          sx={{
            display: "flex",
            alignItems: "center",
            background: (theme) =>
              theme.palette.mode === "dark" ? "#242425" : "#d0d5dd",
            p: 3,
            pb: 1.5,
            borderTopRightRadius: "18px",
            borderTopLeftRadius: "18px",
          }}
        >
          <Skeleton variant="text" width="150px" height={30} />
        </Box>
        <Box sx={{ p: 3 }}>
          <Skeleton
            variant="rectangular"
            width="100%"
            height={100}
            sx={{ borderRadius: "8px" }}
          />
        </Box>
      </Paper>

      {/* Generalizations & Specializations Skeletons */}
      <Stack
        direction={width < 1050 ? "column" : "row"}
        spacing={3}
        sx={{ mb: 2 }}
      >
        {/* Generalizations Skeleton */}
        <Paper
          elevation={9}
          sx={{
            borderRadius: "30px",
            borderBottomRightRadius: "18px",
            borderBottomLeftRadius: "18px",
            width: "100%",
            minHeight: "150px",
          }}
        >
          <Box
            sx={{
              display: "flex",
              alignItems: "center",
              background: (theme) =>
                theme.palette.mode === "dark" ? "#242425" : "#d0d5dd",
              p: 2,
            }}
          >
            <Skeleton variant="text" width="150px" height={30} />
          </Box>
          <Box sx={{ p: 2 }}>
            <Skeleton
              variant="rectangular"
              width="100%"
              height={80}
              sx={{ borderRadius: "8px", mb: 1 }}
            />
            <Skeleton
              variant="rectangular"
              width="80%"
              height={40}
              sx={{ borderRadius: "8px" }}
            />
          </Box>
        </Paper>

        {/* Specializations Skeleton */}
        <Paper
          elevation={9}
          sx={{
            borderRadius: "30px",
            borderBottomRightRadius: "18px",
            borderBottomLeftRadius: "18px",
            width: "100%",
            minHeight: "150px",
          }}
        >
          <Box
            sx={{
              display: "flex",
              alignItems: "center",
              background: (theme) =>
                theme.palette.mode === "dark" ? "#242425" : "#d0d5dd",
              p: 2,
            }}
          >
            <Skeleton variant="text" width="150px" height={30} />
          </Box>
          <Box sx={{ p: 2 }}>
            <Skeleton
              variant="rectangular"
              width="100%"
              height={80}
              sx={{ borderRadius: "8px", mb: 1 }}
            />
            <Skeleton
              variant="rectangular"
              width="60%"
              height={40}
              sx={{ borderRadius: "8px" }}
            />
          </Box>
        </Paper>
      </Stack>

      {/* IsPartOf & Parts Skeletons */}
      <Stack
        direction={width < 1050 ? "column" : "row"}
        spacing={3}
        sx={{ mb: 2 }}
      >
        {/* IsPartOf Skeleton */}
        <Paper
          elevation={9}
          sx={{
            borderRadius: "30px",
            borderBottomRightRadius: "18px",
            borderBottomLeftRadius: "18px",
            width: "100%",
            minHeight: "150px",
          }}
        >
          <Box
            sx={{
              display: "flex",
              alignItems: "center",
              background: (theme) =>
                theme.palette.mode === "dark" ? "#242425" : "#d0d5dd",
              p: 2,
            }}
          >
            <Skeleton variant="text" width="120px" height={30} />
          </Box>
          <Box sx={{ p: 2 }}>
            <Skeleton
              variant="rectangular"
              width="100%"
              height={80}
              sx={{ borderRadius: "8px", mb: 1 }}
            />
            <Skeleton
              variant="rectangular"
              width="70%"
              height={40}
              sx={{ borderRadius: "8px" }}
            />
          </Box>
        </Paper>

        {/* Parts Skeleton */}
        <Paper
          elevation={9}
          sx={{
            borderRadius: "30px",
            borderBottomRightRadius: "18px",
            borderBottomLeftRadius: "18px",
            width: "100%",
            minHeight: "150px",
          }}
        >
          <Box
            sx={{
              display: "flex",
              alignItems: "center",
              background: (theme) =>
                theme.palette.mode === "dark" ? "#242425" : "#d0d5dd",
              p: 2,
            }}
          >
            <Skeleton variant="text" width="100px" height={30} />
          </Box>
          <Box sx={{ p: 2 }}>
            <Skeleton
              variant="rectangular"
              width="100%"
              height={80}
              sx={{ borderRadius: "8px", mb: 1 }}
            />
            <Skeleton
              variant="rectangular"
              width="90%"
              height={40}
              sx={{ borderRadius: "8px" }}
            />
          </Box>
        </Paper>
      </Stack>

      {/* Additional Generic Property Skeletons */}
      {Array.from({ length: 2 }).map((_, index) => (
        <Paper
          key={`generic-property-skeleton-${index}`}
          elevation={9}
          sx={{
            borderRadius: "20px",
            width: "100%",
            mb: 2,
          }}
        >
          <Box
            sx={{
              display: "flex",
              alignItems: "center",
              background: (theme) =>
                theme.palette.mode === "dark" ? "#242425" : "#d0d5dd",
              p: 3,
              pb: 1.5,
              borderTopRightRadius: "18px",
              borderTopLeftRadius: "18px",
            }}
          >
            <Skeleton variant="text" width="150px" height={30} />
          </Box>
          <Box sx={{ p: 3 }}>
            <Skeleton
              variant="rectangular"
              width="100%"
              height={100}
              sx={{ borderRadius: "8px" }}
            />
          </Box>
        </Paper>
      ))}
    </Box>
  );
};

const Node = ({
  currentVisibleNode,
  setCurrentVisibleNode,
  setSnackbarMessage,
  mainSpecializations,
  relatedNodes,
  fetchNode,
  addNodesToCache,
  user,
  navigateToNode,
  searchWithFuse,
  locked: lockedProp,
  selectedDiffNode,
  displaySidebar,
  activeSidebar,
  currentImprovement,
  eachOntologyPath,
  setRelatedNodes,
  checkedItems,
  setCheckedItems,
  checkedItemsCopy,
  setCheckedItemsCopy,
  searchValue,
  setSearchValue,
  clonedNodesQueue,
  setClonedNodesQueue,
  newOnes,
  setNewOnes,
  loadingIds,
  setLoadingIds,
  selectedProperty,
  setSelectedProperty,
  removedElements,
  setRemovedElements,
  addedElements,
  setAddedElements,
  handleCloseAddLinksModel,
  setSelectedCollection,
  selectedCollection,
  appName,
  enableEdit: enableEditProp,
  setEnableEdit,
  editableProperty,
  setEditableProperty,
  onInstantTreeUpdate,
  isLoadingNodeDetails = false,
  nodesWithComments,
  onOpenInNavigator,
  readOnly = false,
}: INodeProps) => {
  const isONetNode = !!currentVisibleNode?.oNetTask;
  // A node can have both ordinary specializations and O*NET tasks under it;
  // they are shown as two lists, so hide an empty one but keep an empty
  // Specializations list when there are no O*NET tasks at all.
  const { hasRegularSpecializations, hasONetSpecializations } = useMemo(() => {
    let regular = false;
    let onet = false;
    for (const collection of currentVisibleNode?.specializations || []) {
      for (const node of collection?.nodes || []) {
        if (relatedNodes[node.id]?.oNetTask) onet = true;
        else regular = true;
      }
    }
    return { hasRegularSpecializations: regular, hasONetSpecializations: onet };
  }, [currentVisibleNode?.specializations, relatedNodes]);
  // The compass re-renders when this changes, so a neighbor's O*NET flag
  // arriving late still turns its text orange.
  // The sticky title bar; the compass fits into the part of it this leaves
  // visible once the page is scrolled.
  const titleBarRef = useRef<HTMLDivElement | null>(null);
  // The compass's Back history, kept here: the compass is rebuilt each time
  // this page shows a node it has to read first, and would forget it.
  const backHistory = useBackHistory(currentVisibleNode, navigateToNode);
  const compassKey = useMemo(
    () => compassONetKey(currentVisibleNode, relatedNodes),
    [currentVisibleNode, relatedNodes],
  );
  // A skill's proposal is not a stored node: it is read-only here, so the
  // page never writes it or its title to the ontology.
  const temporary = (currentVisibleNode as any)?._temporary === true;
  const locked = lockedProp || isONetNode || readOnly || temporary;
  const enableEdit =
    isONetNode || readOnly || temporary ? false : enableEditProp;
  // const [newTitle, setNewTitle] = useState<string>("");
  // const [description, setDescription] = useState<string>("");
  const isSmallScreen = useMediaQuery("(max-width: 600px)");
  const muiTheme = useTheme();
  // With a review open the content area shows the proposal review
  // workspace instead of the node's properties. The title header stays.
  const reviewMode = useReviewMode();
  // A skill's proposal is not stored: the page builds this node in the UI
  // only, and here it draws the skill's flowchart and SKILL.md.
  const skillProposal = (currentVisibleNode as any)._skillProposal as
    | SkillProposal
    | undefined;
  // The way out of a skill's page: to the node the skill sits under in the
  // outline, so the outline stays where it is.
  const skillParentId: string | undefined = skillProposal
    ? (currentVisibleNode as any).primaryParentId
    : undefined;
  const skillParentTitle =
    (skillParentId && relatedNodes[skillParentId]?.title) ||
    (skillProposal?.skillFlowchart?.parent?.id === skillParentId
      ? skillProposal?.skillFlowchart?.parent?.title
      : undefined);
  const skillExit = skillParentId
    ? {
        label: skillParentTitle ? `Back to ${skillParentTitle}` : "Close",
        onExit: () => navigateToNode(skillParentId),
      }
    : undefined;

  const [cloning, setCloning] = useState<string | null>(null);

  const { confirmIt, ConfirmDialog } = useConfirmDialog();
  const [selectTitle, setSelectTitle] = useState(false);
  const db = getFirestore();
  const storage = getStorage();
  const [expandedNodes, setExpandedNodes] = useState<Set<string>>(new Set());
  const [width, setWidth] = useState<number>(0);

  /* */
  const [glowIds, setGlowIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    const element = document.getElementById("node-section");
    if (element) {
      const resizeObserver = new ResizeObserver((entries) => {
        for (let entry of entries) {
          setWidth(entry.target.clientWidth);
        }
      });

      resizeObserver.observe(element);

      return () => {
        resizeObserver.disconnect();
      };
    }
  }, []);

  const searchResultsForSelection = useMemo(() => {
    const propertyType = currentVisibleNode.propertyType?.[selectedProperty] as
      | INodeTypes
      | undefined;
    if (propertyType) {
      return searchWithFuse(searchValue, propertyType);
    }
    if (
      selectedProperty === "specializations" ||
      selectedProperty === "generalizations" ||
      selectedProperty === "parts" ||
      selectedProperty === "isPartOf"
    ) {
      return searchWithFuse(searchValue, currentVisibleNode.nodeType);
    }
    return [];
  }, [searchValue, selectedProperty, currentVisibleNode, searchWithFuse]);

  const addACloneNodeQueue = async (
    nodeId: string,
    title?: string,
    sourceCollection?: string,
  ) => {
    let node: INode | null = relatedNodes[nodeId] || null;
    if (!node) {
      const fetchedNode = await fetchNode(nodeId);
      if (!fetchedNode) {
        return null;
      }
      node = fetchedNode;
    }

    const newId = doc(collection(db, NODES)).id;
    const newTitle = title ? title : `New ${node.title}`;
    setClonedNodesQueue(
      (prev: {
        [nodeId: string]: {
          title: string;
          id: string;
          property: string;
          sourceCollection?: string;
        };
      }) => ({
        ...prev,
        [newId]: {
          title: newTitle,
          id: nodeId,
          property: selectedProperty,
          ...(sourceCollection ? { sourceCollection } : {}),
        },
      }),
    );
    setNewOnes((newOnes: any) => {
      let _oldChecked = new Set(newOnes);
      if (_oldChecked.has(newId)) {
        _oldChecked.delete(newId);
      } else {
        _oldChecked.add(newId);
      }
      return _oldChecked;
    });
    return newId;
  };

  const cloneNode = useCallback(
    async (
      nodeId: string,
      searchValue: string | null,
      newId: string | null,
      mProperty: string,
      collectionName: string = "main",
    ): Promise<INode | null> => {
      try {
        setCloning(nodeId);
        const parentNodeRef = doc(collection(db, NODES), nodeId);

        // Extract data from the original node document.
        let parentNodeData: INode | null = relatedNodes[nodeId] || null;
        if (!parentNodeData) {
          const fetchedNode = await fetchNode(nodeId);
          if (!fetchedNode) {
            setCloning("");
            return null;
          }
          parentNodeData = fetchedNode;
        }

        // Create a reference for the new node document in Firestore.
        const newNodeRef =
          newId !== null
            ? doc(collection(db, NODES), newId)
            : doc(collection(db, NODES));

        let newTitle =
          searchValue !== null ? searchValue : `New ${parentNodeData.title}`;

        // Generate a unique title based on existing specializations
        const specializationsTitles = parentNodeData.specializations.flatMap(
          (collection) =>
            collection.nodes.map((spec) => relatedNodes[spec.id]?.title || ""),
        );
        newTitle = generateUniqueTitle(newTitle, specializationsTitles);

        // Generate new inheritance structure
        const inheritance = generateInheritance(
          parentNodeData.inheritance,
          nodeId,
          parentNodeData.title ?? "",
        );

        // Create the new node object
        const newNode = createNewNode(
          parentNodeData,
          newNodeRef.id,
          newTitle,
          inheritance,
          nodeId,
          user.uname,
          appName,
        );

        // Handle specific property updates for `parts` and `isPartOf`
        if (mProperty === "parts") {
          if (
            newNode.properties.isPartOf &&
            Array.isArray(newNode.properties.isPartOf)
          ) {
            const mainIdx = newNode.properties.isPartOf.findIndex(
              (c) => c.collectionName === "main",
            );
            if (mainIdx === -1) {
              newNode.properties.isPartOf.push({
                collectionName: "main",
                nodes: [
                  {
                    id: currentVisibleNode?.id,
                    title: currentVisibleNode?.title ?? "",
                  },
                ],
              });
            } else {
              newNode.properties.isPartOf[mainIdx].nodes.push({
                id: currentVisibleNode?.id,
                title: currentVisibleNode?.title ?? "",
              });
            }
          }
        }
        if (mProperty === "isPartOf") {
          if (
            newNode.properties.parts &&
            Array.isArray(newNode.properties.parts)
          ) {
            const mainIdx = newNode.properties.parts.findIndex(
              (c) => c.collectionName === "main",
            );
            if (mainIdx === -1) {
              newNode.properties.parts.push({
                collectionName: "main",
                nodes: [
                  {
                    id: currentVisibleNode?.id,
                    title: currentVisibleNode?.title ?? "",
                  },
                ],
              });
            } else {
              newNode.properties.parts[mainIdx].nodes.push({
                id: currentVisibleNode?.id,
                title: currentVisibleNode?.title ?? "",
              });
            }
          }
        }

        // Handle the addition of specializations or generalizations
        if (
          mProperty === "specializations" ||
          mProperty === "generalizations"
        ) {
          if (mProperty === "specializations") {
            const alreadyExistIndex =
              newNode.generalizations[0].nodes.findIndex(
                (n) => n.id === currentVisibleNode?.id,
              );
            if (alreadyExistIndex === -1) {
              newNode.generalizations[0].nodes.push({
                id: currentVisibleNode?.id,
                title: currentVisibleNode?.title ?? "",
              });
            }
          }

          if (mProperty === "generalizations") {
            const alreadyExistIndex =
              newNode.specializations[0].nodes.findIndex(
                (n) => n.id === currentVisibleNode?.id,
              );
            if (alreadyExistIndex === -1) {
              newNode.specializations[0].nodes.push({
                id: currentVisibleNode?.id,
                title: currentVisibleNode?.title ?? "",
              });
            }
          }
        } else if (mProperty === "parts") {
          // Keeps parts out of the catch-all else below that
          // would self-reference newNode.id into its own parts
        } else {
          // Handling property updates
          if (newNode.inheritance[mProperty]?.ref) {
            // Fetch inheritance reference if missing
            const inheritanceRefId = newNode.inheritance[mProperty].ref;
            let inheritanceRefNode: INode | null =
              relatedNodes[inheritanceRefId] || null;
            if (!inheritanceRefNode) {
              const fetchedNode = await fetchNode(inheritanceRefId);
              if (!fetchedNode) {
                setCloning("");
                return null;
              }
              inheritanceRefNode = fetchedNode;
            }

            newNode.properties[mProperty] = JSON.parse(
              JSON.stringify(inheritanceRefNode.properties[mProperty]),
            );
          }

          if (Array.isArray(newNode.properties[mProperty])) {
            const targetPropertyCollection = newNode.properties[mProperty].find(
              (collection) => collection.collectionName === "main",
            );

            // If the property collection does not exist, create it

            if (!targetPropertyCollection) {
              newNode.properties[mProperty].push({
                collectionName: "main",
                nodes: [],
              });
            }

            // Push the new node ID into the corresponding property collection
            const propertyCollectionToUpdate = newNode.properties[
              mProperty
            ].find((collection) => collection.collectionName === "main");
            propertyCollectionToUpdate?.nodes.push({
              id: newNode.id,
              title: newNode.title ?? "",
            });
            if (!newNode.propertyOf) {
              newNode.propertyOf = {
                [mProperty]: [{ collectionName: "main", nodes: [] }],
              };
            }
            if (!newNode.propertyOf[mProperty]) {
              newNode.propertyOf[mProperty] = [
                { collectionName: "main", nodes: [] },
              ];
            }
            newNode.propertyOf[mProperty][0].nodes.push({
              id: newNode.id,
              title: newNode.title ?? "",
            });

            if (newNode.inheritance[mProperty]?.ref) {
              // Fetch inheritance reference if missing
              const inheritanceRefId = newNode.inheritance[mProperty].ref;
              let inheritedFromNode: INode | null =
                relatedNodes[inheritanceRefId] || null;
              if (!inheritedFromNode) {
                const fetchedNode = await fetchNode(inheritanceRefId);
                if (!fetchedNode) {
                  setCloning("");
                  return null;
                }
                inheritedFromNode = fetchedNode;
              }

              const referencedProperty =
                inheritedFromNode.properties[mProperty];
              if (Array.isArray(referencedProperty)) {
                const links = referencedProperty.flatMap((c) => c.nodes);
                if (mProperty === "parts" || mProperty === "isPartOf") {
                  updatePartsAndPartsOf(
                    links,
                    {
                      id: currentVisibleNode?.id,
                      title: currentVisibleNode?.title ?? "",
                    },
                    mProperty === "parts" ? "isPartOf" : "parts",
                    db,
                    relatedNodes,
                  );
                } else {
                  updatePropertyOf(
                    links,
                    { id: currentVisibleNode?.id },
                    mProperty,
                    relatedNodes,
                    db,
                  );
                }
              }
            }

            if (newNode) {
              let updateObject: any = {
                [`properties.${mProperty}`]: newNode.properties[mProperty],
                [`inheritance.${mProperty}.ref`]: null,
                [`inheritance.${mProperty}.title`]: "",
              };
              const reference = newNode.inheritance[mProperty]?.ref;
              if (reference) {
                if (
                  relatedNodes[reference].textValue &&
                  relatedNodes[reference].textValue.hasOwnProperty(mProperty)
                ) {
                  updateObject = {
                    ...updateObject,
                    [`textValue.${mProperty}`]:
                      relatedNodes[reference].textValue[mProperty],
                  };
                }
              }
            }
          }

          // Update inheritance (if needed)
          updateInheritance({
            nodeId: currentVisibleNode?.id,
            updatedProperties: [mProperty],
            db,
          });
        }
        setRelatedNodes((prev: { [id: string]: INode }) => {
          prev[newNode.id] = {
            ...newNode,
            locked: false,
          };
          return prev;
        });

        // Create a new document in Firestore for the cloned node
        await setDoc(newNodeRef, {
          ...newNode,
          locked: false,
          createdAt: new Date(),
        });
        await Post("/triggerChroma", {
          nodeId: newNodeRef.id,
          update: true,
        });

        saveNewChangeLog(db, {
          nodeId: newNodeRef.id,
          modifiedBy: user?.uname,
          modifiedProperty: "",
          previousValue: null,
          newValue: null,
          modifiedAt: new Date(),
          changeType: "add node",
          fullNode: newNode,
          ...(appName ? { appName } : {}),
        });

        setCloning(null);
        // Update the parent node's specializations
        await updateSpecializations(
          parentNodeData,
          newNodeRef.id,
          collectionName,
          newNode.title ?? "",
        );

        // Update the original parent node
        await updateDoc(parentNodeRef, {
          ...parentNodeData,
          updatedAt: new Date(),
        });

        // Instant tree update for local user
        if (onInstantTreeUpdate) {
          onInstantTreeUpdate((tree) => {
            return addLinkToNode(
              tree,
              nodeId,
              newNodeRef.id,
              mProperty,
              collectionName,
              relatedNodes,
              newNode.title,
              newNode.nodeType,
            );
          });
        }

        // Return the newly created node
        return newNode;
      } catch (error: any) {
        confirmIt(
          "There was an error while creating the new node, please try again",
          "OK",
          "",
        );
        console.error(error);
        recordLogs({
          type: "error",
          error: JSON.stringify({
            name: error.name,
            message: error.message,
            stack: error.stack,
          }),
          at: "saveChangeLog",
        });
        return null;
      }
    },
    [db, user.uname, relatedNodes, currentVisibleNode?.id],
  );

  // This function handles the cloning of a node.
  const handleCloning = async (
    node: { id: string },
    searchValue = null,
    newId = null,
    collectionName: string = "main",
    property: string = selectedProperty,
  ) => {
    // Call the asynchronous function to clone the node with the given ID.
    // Close the modal or perform any necessary cleanup.
    // handleCloseAddLinksModel();
    await cloneNode(node.id, searchValue, newId, property, collectionName);
  };

  const editStructuredProperty = async (
    property: string,
    collectionName: string,
  ) => {
    setSelectedProperty(property);

    if (selectedProperty) {
      handleCloseAddLinksModel();
    }
    if (collectionName) {
      setSelectedCollection(collectionName);
    }
    setSelectedProperty(property);

    let previousCheckedItems: string[] = [];
    // Handle specializations or generalizations
    if (property === "specializations" || property === "generalizations") {
      const _p = JSON.parse(JSON.stringify(currentVisibleNode[property]));
      setEditableProperty(_p);
      previousCheckedItems = _p
        .flatMap((l: ICollection) => l.nodes)
        .map((n: { id: string }) => n.id);
    } else {
      // Handle properties case
      let propertyCollection = currentVisibleNode.properties[property];
      // Parts are edited from this node's `properties.parts` only (same as
      // display); do not pull the collection from inheritance.parts.ref.
      const reference =
        property === "parts"
          ? null
          : currentVisibleNode.inheritance?.[property]?.ref || null;
      if (reference) {
        let referenceNode: INode | null = relatedNodes[reference] || null;
        if (!referenceNode) {
          const fetchedNode = await fetchNode(reference);
          if (!fetchedNode) {
            return;
          }
          referenceNode = fetchedNode;
        }
        propertyCollection = referenceNode.properties[property];
      }
      previousCheckedItems = (propertyCollection || [])
        .flatMap((l: ICollection) => l.nodes || [])
        .map((n: { id: string }) => n.id);

      setEditableProperty(JSON.parse(JSON.stringify(propertyCollection || [])));
    }
    setCheckedItems(new Set(previousCheckedItems));
    setCheckedItemsCopy(new Set(previousCheckedItems));
  };

  const selectFromTree = () => {
    if (
      ["parts", "isPartOf", "specializations", "generalizations"].includes(
        selectedProperty,
      )
    ) {
      return (
        mainSpecializations[currentVisibleNode.nodeType]?.specializations || {}
      );
    } else {
      const propertyType = currentVisibleNode.propertyType[selectedProperty];

      return mainSpecializations[propertyType]?.specializations || {};
    }
  };

  const handleSaveLinkChanges = useCallback(
    async (
      removedElements: string[],
      addedElements: string[],
      selectedProperty: string,
      nodeId: string,
      selectedCollection: string,
    ) => {
      try {
        if (
          (removedElements.length === 0 && addedElements.length === 0) ||
          !selectedProperty
        ) {
          return;
        }

        const getTitleFromCacheOrDb = async (id: string) => {
          const cached = relatedNodes[id]?.title;
          if (cached) return cached;
          const fetched = await fetchNode(id);
          return fetched?.title || "";
        };

        const addedLinks = await Promise.all(
          new Array(...addedElements).map(async (l) => ({
            id: l,
            title: await getTitleFromCacheOrDb(l),
          })),
        );
        const removedLinks = new Array(...removedElements).map((l) => ({
          id: l,
        }));

        // Generic link-typed properties (actor, …) are saved through the API.
        // The structural edges below keep their existing flow.
        if (
          !["specializations", "generalizations", "parts", "isPartOf"].includes(
            selectedProperty,
          )
        ) {
          const targetNodeTitle = relatedNodes[nodeId]?.title ?? "";

          // Show the edited links right away, starting from the collections
          // the user actually saw: while inheriting, those live on the
          // referenced node, not in this node's own (stale) copy.
          setCurrentVisibleNode((prev: any) => {
            if (!prev || prev.id !== nodeId) return prev;
            const ref = prev.inheritance?.[selectedProperty]?.ref;
            const base =
              ref && relatedNodes[ref]
                ? relatedNodes[ref].properties[selectedProperty]
                : prev.properties[selectedProperty];
            const next: ICollection[] = JSON.parse(
              JSON.stringify(
                Array.isArray(base) && base.length
                  ? base
                  : [{ collectionName: "main", nodes: [] }],
              ),
            );
            for (const c of next) {
              c.nodes = (c.nodes || []).filter(
                (n: { id: string }) => !removedElements.includes(n.id),
              );
            }
            let i = next.findIndex(
              (c) => c.collectionName === selectedCollection,
            );
            if (i === -1) i = 0;
            const existing = new Set(
              next.flatMap((c) => c.nodes.map((n: { id: string }) => n.id)),
            );
            next[i].nodes.push(
              ...addedLinks.filter((l) => !existing.has(l.id)),
            );
            return {
              ...prev,
              properties: { ...prev.properties, [selectedProperty]: next },
              inheritance: {
                ...prev.inheritance,
                [selectedProperty]: {
                  ...prev.inheritance?.[selectedProperty],
                  ref: null,
                  title: "",
                },
              },
            };
          });

          try {
            await Post("/nodes/properties/update", {
              action: "change-links",
              nodeId,
              propertyName: selectedProperty,
              added: addedElements,
              removed: removedElements,
              collectionName: selectedCollection || "main",
              ...(appName ? { appName } : {}),
            });

            if (onInstantTreeUpdate) {
              const cols =
                (relatedNodes[nodeId]?.properties?.[
                  selectedProperty
                ] as ICollection[]) || [];
              let collectionIdx = cols.findIndex(
                (c) => c.collectionName === selectedCollection,
              );
              if (collectionIdx === -1) collectionIdx = 0;
              onInstantTreeUpdate((tree) => {
                let updatedTree = tree;
                for (const removedId of removedElements) {
                  updatedTree = removeLinkFromNode(
                    updatedTree,
                    nodeId,
                    removedId,
                    selectedProperty,
                    collectionIdx,
                  );
                }
                for (const addedId of addedElements) {
                  updatedTree = addLinkToNode(
                    updatedTree,
                    nodeId,
                    addedId,
                    selectedProperty,
                    selectedCollection || "main",
                    relatedNodes,
                    relatedNodes[addedId]?.title,
                  );
                }
                return updatedTree;
              });
            }
          } catch (error: any) {
            // The save failed, so re-fetch the node and reset the view
            // (only if the user is still looking at it).
            const fresh = await fetchNode(nodeId);
            setCurrentVisibleNode((prev: any) =>
              prev?.id === nodeId && fresh ? fresh : prev,
            );
            const reason =
              (typeof error === "string" ? error : error?.message) ||
              "Please try again.";
            setSnackbarMessage(
              `Failed to update "${selectedProperty}" on "${targetNodeTitle}": ${reason}`,
            );
            recordLogs({
              type: "error",
              error: JSON.stringify({
                name: error?.name,
                message: typeof error === "string" ? error : error?.message,
                stack: error?.stack,
              }),
              at: "handleSaveLinkChanges",
            });
          }
          return;
        }

        // Specializations/generalizations go through the hierarchy API. The
        // client sends the full new value; the server handles the rest (reverse
        // links, inheritance, derived paths, moving orphans under their root).
        if (
          selectedProperty === "specializations" ||
          selectedProperty === "generalizations"
        ) {
          const baseNode =
            currentVisibleNode?.id === nodeId
              ? currentVisibleNode
              : relatedNodes[nodeId];
          const source = (baseNode as any)?.[selectedProperty];
          const next: ICollection[] =
            Array.isArray(source) && source.length
              ? JSON.parse(JSON.stringify(source))
              : [{ collectionName: "main", nodes: [] }];
          for (const c of next) {
            c.nodes = (c.nodes || []).filter(
              (n: { id: string }) => !removedElements.includes(n.id),
            );
          }
          let i = next.findIndex(
            (c) => c.collectionName === selectedCollection,
          );
          if (i === -1) i = 0;
          const existing = new Set(
            next.flatMap((c) => c.nodes.map((n: { id: string }) => n.id)),
          );
          next[i].nodes.push(...addedLinks.filter((l) => !existing.has(l.id)));

          if (
            selectedProperty === "generalizations" &&
            next.flatMap((c) => c.nodes).length === 0
          ) {
            await confirmIt(
              "You cannot remove all the generalizations for this node. Make sure it links to at least one generalization.",
              "OK",
              "",
            );
            return;
          }

          setCurrentVisibleNode((prev: any) =>
            prev && prev.id === nodeId
              ? { ...prev, [selectedProperty]: next }
              : prev,
          );

          pendingWrites.start(nodeId, selectedProperty);
          try {
            await Post("/nodes/hierarchy/link", {
              nodeId,
              side: selectedProperty,
              value: next,
              ...(appName ? { appName } : {}),
            });

            if (onInstantTreeUpdate) {
              let collectionIdx = next.findIndex(
                (c) => c.collectionName === selectedCollection,
              );
              if (collectionIdx === -1) collectionIdx = 0;
              onInstantTreeUpdate((tree) => {
                let updatedTree = tree;
                for (const removedId of removedElements) {
                  updatedTree = removeLinkFromNode(
                    updatedTree,
                    nodeId,
                    removedId,
                    selectedProperty,
                    collectionIdx,
                  );
                }
                for (const addedId of addedElements) {
                  updatedTree = addLinkToNode(
                    updatedTree,
                    nodeId,
                    addedId,
                    selectedProperty,
                    selectedCollection || "main",
                    relatedNodes,
                    relatedNodes[addedId]?.title,
                  );
                }
                return updatedTree;
              });
            }

            // If a removed child lost its last generalization, the server moved
            // it under its root. Show it there so it doesn't disappear until the
            // snapshot lands.
            if (selectedProperty === "specializations" && onInstantTreeUpdate) {
              for (const removedId of removedElements) {
                const childGensAfter = (
                  relatedNodes[removedId]?.generalizations || []
                )
                  .flatMap((c: ICollection) => c.nodes)
                  .filter((g: { id: string }) => g.id !== nodeId);
                if (childGensAfter.length > 0) continue;
                const freshChild = await fetchNode(removedId, true);
                const childRootId = freshChild?.generalizations?.flatMap(
                  (c) => c.nodes,
                )[0]?.id;
                if (childRootId) {
                  onInstantTreeUpdate((tree) =>
                    addLinkToNode(
                      tree,
                      childRootId,
                      removedId,
                      "specializations",
                      "unclassified",
                      relatedNodes,
                      freshChild?.title,
                      freshChild?.nodeType,
                    ),
                  );
                }
              }
            }
          } catch (error: any) {
            // The save failed, so re-fetch the node and reset the view
            // (only if the user is still looking at it).
            const fresh = await fetchNode(nodeId);
            setCurrentVisibleNode((prev: any) =>
              prev?.id === nodeId && fresh ? fresh : prev,
            );
            const reason =
              (typeof error === "string" ? error : error?.message) ||
              "Please try again.";
            setSnackbarMessage(
              `Failed to update "${selectedProperty}": ${reason}`,
            );
            recordLogs({
              type: "error",
              error: JSON.stringify({
                name: error?.name,
                message: typeof error === "string" ? error : error?.message,
                stack: error?.stack,
              }),
              at: "handleSaveLinkChanges",
            });
          } finally {
            pendingWrites.end(nodeId, selectedProperty);
          }
          return;
        }

        // Close the modal or perform any other necessary actions
        // Get the node document from the database
        const nodeDoc = await getDoc(doc(collection(db, NODES), nodeId));
        let previousValue: ICollection[] | null = null;

        // If the node document does not exist, return early
        if (!nodeDoc.exists()) return;

        // Extract existing node data from the document
        const nodeData = nodeDoc.data() as INode;

        // Handle specializations or generalizations
        if (
          selectedProperty === "specializations" ||
          selectedProperty === "generalizations"
        ) {
          previousValue = JSON.parse(
            JSON.stringify(nodeData[selectedProperty]),
          );
        } else {
          if (Array.isArray(nodeData.properties[selectedProperty])) {
            previousValue = JSON.parse(
              JSON.stringify(nodeData.properties[selectedProperty]),
            );
          }
        }
        // Initialize an empty collection structure if the property doesn't exist or has no collections yet
        if (!previousValue || previousValue.length === 0) {
          previousValue = [{ collectionName: "main", nodes: [] }];
        }
        const newValue = JSON.parse(JSON.stringify(previousValue));
        for (let collection of newValue) {
          collection.nodes = collection.nodes.filter(
            (c: { id: string }) => !removedElements.includes(c.id),
          );
        }
        let collectionIdx = 0;
        if (selectedCollection) {
          collectionIdx = newValue.findIndex(
            (c: { collectionName: string }) =>
              c.collectionName === selectedCollection,
          );
          if (collectionIdx === -1) {
            collectionIdx = 0;
          }
        }
        const allExistingIds = new Set(
          newValue.flatMap((collection: any) =>
            collection.nodes.map((node: { id: string }) => node.id),
          ),
        );

        addedElements = addedElements.filter((id) => !allExistingIds.has(id));

        newValue[collectionIdx].nodes.push(
          ...(await Promise.all(
            addedElements.map(async (id) => ({
              id,
              title: await getTitleFromCacheOrDb(id),
            })),
          )),
        );
        const nodesLength = previousValue
          ?.flatMap((c) => c.nodes)
          .filter((c) => !removedElements.includes(c.id)).length;
        // Prevent removing all generalizations
        if (
          selectedProperty === "generalizations" &&
          nodesLength === 0 &&
          addedElements.length === 0
        ) {
          await confirmIt(
            "You cannot remove all the generalizations for this node. Make sure it links to at least one generalization.",
            "OK",
            "",
          );
          return;
        }

        const parentLogId = doc(collection(db, NODES_LOGS)).id;
        const parentLog = {
          logId: parentLogId,
          nodeId,
          nodeTitle: nodeData.title ?? "",
          changeType: "modify elements" as const,
        };

        for (let linkId of removedElements) {
          await unlinkPropertyOf(
            db,
            selectedProperty,
            nodeId,
            linkId,
            parentLog,
            user?.uname,
            appName,
          );
        }

        // Update links for specializations/generalizations
        if (
          selectedProperty === "specializations" ||
          selectedProperty === "generalizations"
        ) {
          await updateLinks(
            new Array(...addedElements),
            { id: nodeId, title: nodeData.title ?? "" },
            selectedProperty === "specializations"
              ? "generalizations"
              : "specializations",
            relatedNodes,
            db,
            parentLog,
            user?.uname,
            appName,
          );
          nodeData[selectedProperty] = newValue;
        } else {
          nodeData.properties[selectedProperty] = newValue;
        }

        // Update parts/isPartOf links
        if (selectedProperty === "parts" || selectedProperty === "isPartOf") {
          const addedPartLinks = await Promise.all(
            new Array(...addedElements).map(async (lId) => ({
              id: lId,
              title: await getTitleFromCacheOrDb(lId),
            })),
          );
          updatePartsAndPartsOf(
            addedPartLinks,
            { id: nodeId, title: nodeData.title ?? "" },
            selectedProperty === "parts" ? "isPartOf" : "parts",
            db,
            relatedNodes,
          );
        }

        // Reset inheritance if applicable
        if (
          nodeData.inheritance &&
          !["specializations", "generalizations", "isPartOf"].includes(
            selectedProperty,
          )
        ) {
          if (nodeData.inheritance[selectedProperty]) {
            const reference = nodeData.inheritance[selectedProperty].ref;

            if (
              reference &&
              relatedNodes[reference].textValue &&
              relatedNodes[reference].textValue.hasOwnProperty(selectedProperty)
            ) {
              if (!nodeData.textValue) {
                nodeData.textValue = {
                  [selectedProperty]:
                    relatedNodes[reference].textValue[selectedProperty],
                };
              } else {
                nodeData.textValue[selectedProperty] =
                  relatedNodes[reference].textValue[selectedProperty];
              }
            }
            nodeData.inheritance[selectedProperty].ref = null;
            nodeData.inheritance[selectedProperty].title = "";
          }
        }

        // Update other properties if applicable

        if (
          !new Set([
            "specializations",
            "generalizations",
            "parts",
            "isPartOf",
          ]).has(selectedProperty)
        ) {
          const addedLinks = addedElements.map((lId) => {
            return {
              id: lId,
            };
          });
          updatePropertyOf(
            addedLinks,
            { id: nodeId },
            selectedProperty,
            relatedNodes,
            db,
          );
        }

        // Update the node document in the database
        await updateDoc(nodeDoc.ref, nodeData);
        if (
          selectedProperty === "specializations" ||
          selectedProperty === "generalizations"
        ) {
          const seeds = [nodeId, ...addedElements, ...removedElements].filter(
            (x): x is string => Boolean(x),
          );
          const seen = new Set<string>();
          await triggerUpdateDerivedPaths(
            seeds.filter((id) => (seen.has(id) ? false : (seen.add(id), true))),
          );
        }
        //the user modified generalizations
        if (selectedProperty === "generalizations") {
          const currentNewLinks = newValue[0].nodes;
          updateLinksForInheritance(
            db,
            nodeId,
            addedLinks,
            currentNewLinks,
            nodeData,
            relatedNodes,
          );
        }
        if (selectedProperty === "specializations") {
          updateLinksForInheritanceSpecializations(
            db,
            nodeId,
            addedLinks,
            removedLinks,
            nodeData,
            relatedNodes,
          );
        }
        // Update inheritance for non-specialization/generalization properties
        if (
          !["specializations", "generalizations", "isPartOf"].includes(
            selectedProperty,
          )
        ) {
          updateInheritance({
            nodeId,
            updatedProperties: [selectedProperty],
            db,
          });
        }

        saveNewChangeLog(
          db,
          {
            nodeId: nodeId,
            modifiedBy: user?.uname,
            modifiedProperty: selectedProperty,
            previousValue,
            newValue: newValue,
            modifiedAt: new Date(),
            changeType: "modify elements",
            fullNode: nodeData,
            ...(appName ? { appName } : {}),
          },
          parentLogId,
        );

        // Instant tree update for local user
        if (onInstantTreeUpdate) {
          onInstantTreeUpdate((tree) => {
            let updatedTree = tree;

            // Remove links
            for (const removedId of removedElements) {
              updatedTree = removeLinkFromNode(
                updatedTree,
                nodeId,
                removedId,
                selectedProperty,
                collectionIdx,
              );
            }

            // Add links
            for (const addedId of addedElements) {
              updatedTree = addLinkToNode(
                updatedTree,
                nodeId,
                addedId,
                selectedProperty,
                selectedCollection || "main",
                relatedNodes,
                relatedNodes[addedId]?.title,
              );
            }

            return updatedTree;
          });
        }
      } catch (error: any) {
        // Handle any errors that occur during the process
        console.error(error);
        recordLogs({
          type: "error",
          error: JSON.stringify({
            name: error.name,
            message: error.message,
            stack: error.stack,
          }),
          at: "handleSaveLinkChanges",
        });
      }
    },
    [
      checkedItems,
      db,
      relatedNodes,
      appName,
      onInstantTreeUpdate,
      user?.uname,
      setCurrentVisibleNode,
      setSnackbarMessage,
      fetchNode,
      currentVisibleNode,
      confirmIt,
    ],
  );

  //  function to handle the deletion of a Node
  const deleteNode = useCallback(async () => {
    try {
      // Confirm deletion with the user using a custom confirmation dialog

      if (!user?.uname) return;

      const specializations = currentVisibleNode.specializations.flatMap(
        (n) => n.nodes,
      );

      if (specializations.length > 0) {
        if (checkIfCanDeleteANode(relatedNodes, specializations)) {
          await confirmIt(
            <Box>
              <DeleteForeverIcon sx={{ color: "orange" }} />
              <Typography sx={{ mt: 2 }}>
                To delete a node, you need to first delete its specializations
                or move them under a different generalization.
              </Typography>
            </Box>,
            "Ok",
            "",
          );
          return;
        }
      }
      if (
        await confirmIt(
          <Box>
            <DeleteForeverIcon sx={{ color: "orange" }} />
            <Typography sx={{ mt: 2, fontWeight: "bold" }}>
              Are you sure you want to delete this Node?
            </Typography>
          </Box>,
          "Delete Node",
          "Keep Node",
        )
      ) {
        const currentNode: INode = JSON.parse(
          JSON.stringify(currentVisibleNode),
        );
        // Retrieve the document reference of the node to be deleted
        for (let collection of currentVisibleNode.generalizations) {
          if (collection.nodes.length > 0) {
            setCurrentVisibleNode(relatedNodes[collection.nodes[0].id]);
            break;
          }
        }

        const nodeRef = doc(collection(db, NODES), currentNode.id);
        // call removeIsPartOf function to remove the node link from all the nodes where it's linked
        await removeIsPartOf(db, currentNode as INode, user?.uname);
        // Update the user document by removing the deleted node's ID
        await updateDoc(nodeRef, {
          deleted: true,
          deletedAt: new Date(),
          deletedBy: user.uname,
        });
        await Post("/triggerChroma", {
          deleted: true,
          nodeId: currentNode.id,
        });
        saveNewChangeLog(db, {
          nodeId: currentNode.id,
          modifiedBy: user?.uname,
          modifiedProperty: null,
          previousValue: null,
          newValue: null,
          modifiedAt: new Date(),
          changeType: "delete node",
          fullNode: currentNode,
          ...(appName ? { appName } : {}),
        });
        // Record a log entry for the deletion action
        clearNodeNotifications(nodeRef.id);
        recordLogs({
          action: "Deleted Node",
          node: currentVisibleNode?.id,
        });
      }
    } catch (error: any) {
      // Log any errors that occur during the execution of the function
      console.error(error);
      recordLogs({
        type: "error",
        error: JSON.stringify({
          name: error.name,
          message: error.message,
          stack: error.stack,
        }),
      });
    }
  }, [currentVisibleNode?.id, user?.uname, relatedNodes, currentVisibleNode]);

  const handleToggle = useCallback(
    (nodeId: string) => {
      setExpandedNodes((prevExpanded: Set<string>) => {
        const newExpanded = new Set(prevExpanded);
        if (newExpanded.has(nodeId)) {
          newExpanded.delete(nodeId);
        } else {
          newExpanded.add(nodeId);
        }
        return newExpanded;
      });
    },
    [setExpandedNodes],
  );

  const handleLockNode = () => {
    try {
      const nodeRef = doc(collection(db, NODES), currentVisibleNode?.id);
      updateDoc(nodeRef, {
        locked: !currentVisibleNode.locked,
      });
    } catch (error) {
      console.error(error);
    }
  };

  const getTitleNode = useCallback(
    (nodeId: string) => {
      return getTitle(relatedNodes, nodeId);
    },
    [relatedNodes],
  );
  const onGetPropertyValue = useCallback(
    (property: string, structured: boolean = false) => {
      if (property === "parts") {
        if (structured) {
          return currentVisibleNode?.textValue?.[property] || "";
        }
        return currentVisibleNode?.properties?.parts;
      }
      const inheritedProperty = getPropertyValue(
        relatedNodes,
        currentVisibleNode?.inheritance?.[property]?.ref,
        property,
        structured,
      );

      if (inheritedProperty !== null) {
        return inheritedProperty;
      }
      if (
        structured ||
        Array.isArray(currentVisibleNode?.properties?.[property])
      ) {
        return currentVisibleNode?.textValue
          ? currentVisibleNode?.textValue[property] || ""
          : "";
      }
      return currentVisibleNode?.properties?.[property];
    },
    [currentVisibleNode, relatedNodes],
  );

  // Memoized this to prevent useEffect re-runs in YjsEditorWrapper
  const checkDuplicateTitle = useCallback(
    (newTitle: string) => {
      try {
        const fuseSearch = searchWithFuse(newTitle.trim()).slice(0, 10);

        const checkFlag =
          fuseSearch.length > 0 &&
          fuseSearch.some(
            (s) =>
              s.title.trim() === newTitle.trim() &&
              currentVisibleNode?.id !== s.id,
          );

        return checkFlag;
      } catch (error) {
        console.error(error);
      }
    },
    [searchWithFuse, currentVisibleNode?.id],
  );

  const getPath = useCallback(
    (nodeId: string, selectedProperty: string): Set<string> => {
      if (selectedProperty === "generalizations") {
        return new Set([nodeId]);
      }
      if (
        selectedProperty === "specializations" &&
        !!eachOntologyPath[nodeId]
      ) {
        return new Set(eachOntologyPath[nodeId].map((p: any) => p.id));
      }
      return new Set();
    },
    [eachOntologyPath],
  );
  const deleteProperty = async (property: string) => {
    const confirm = await confirmIt(
      <Box>
        <Typography>
          Are you sure you want to delete the property{" "}
          <strong style={{ color: "orange" }}>{property}</strong> from this
          node:
        </Typography>
      </Box>,
      "Yes",
      "Cancel",
    );
    if (!confirm) return;
    if (!currentVisibleNode.properties?.hasOwnProperty(property)) return;

    // Remember which node this was, in case the user navigates away while
    // the request is in flight.
    const targetNodeId = currentVisibleNode?.id;
    const targetNodeTitle = currentVisibleNode?.title ?? "";

    // Remove instantly from the current node's view.
    setCurrentVisibleNode((prev: any) => {
      if (!prev || prev.id !== targetNodeId) return prev;
      const _prev = { ...prev };
      const { [property]: _p, ...restProps } = _prev.properties || {};
      const { [property]: _t, ...restTypes } = _prev.propertyType || {};
      const { [property]: _i, ...restInh } = _prev.inheritance || {};
      _prev.properties = restProps;
      _prev.propertyType = restTypes;
      _prev.inheritance = restInh;
      if (_prev.textValue) {
        const { [property]: _tv, ...restTv } = _prev.textValue;
        _prev.textValue = restTv;
      }
      if (_prev.propertyOf) {
        const { [property]: _po, ...restPo } = _prev.propertyOf;
        _prev.propertyOf = restPo;
      }
      return _prev;
    });

    try {
      await Post("/nodes/properties/update", {
        action: "delete",
        nodeId: targetNodeId,
        propertyName: property,
        ...(appName ? { appName } : {}),
      });
    } catch (error: any) {
      // The save failed, so re-fetch the node and reset the view
      // (only if the user is still looking at it).
      const fresh = await fetchNode(targetNodeId);
      setCurrentVisibleNode((prev: any) =>
        prev?.id === targetNodeId && fresh ? fresh : prev,
      );

      const reason =
        (typeof error === "string" ? error : error?.message) ||
        "Please try again.";
      setSnackbarMessage(
        `Failed to delete property "${property}" from "${targetNodeTitle}": ${reason}`,
      );

      recordLogs({
        type: "error",
        error: JSON.stringify({
          name: error?.name,
          message: typeof error === "string" ? error : error?.message,
          stack: error?.stack,
        }),
        action: "delete property (failed)",
        node: targetNodeId,
      });
    }
  };

  /* "root": "T
  of the direct specializations of 'Act'/'Actor'/'Evaluation Dimension'/'Incentive'/'Reward'.
  The user should not be able to modify the value of this field. Please automatically specify
  it by tracing the generalizations of this descendent activity back to reach one of the direct specializations 
  of 'Act'/'Actor'/'Evaluation Dimension'/'Incentive'/'Reward'. So, obviously the root of the node 'Act'/'Actor'/'Evaluation Dimension'/'Incentive'/'Reward'
  itself and its direct specializations would be empty string because they are already roots."*/
  return (
    <Box
      sx={{
        // padding: "40px 40px 40px 40px",
        // pt: "15px",
        mb: "90px",
      }}
    >
      {isLoadingNodeDetails || !currentVisibleNode?.properties ? (
        <NodeLoadingSkeleton width={width} />
      ) : (
        <>
          <Box
            ref={titleBarRef}
            sx={{
              position: "sticky",
              top: 0,
              mb: reviewMode ? "16px" : "15px",
              zIndex: 100,
              // display: "flex",
              gap: "5px",
              width: "100%",
            }}
          >
            <Text
              appName={appName}
              currentVisibleNode={currentVisibleNode}
              setCurrentVisibleNode={setCurrentVisibleNode}
              relatedNodes={relatedNodes}
              fetchNode={fetchNode}
              property={"title"}
              text={currentVisibleNode.title}
              confirmIt={confirmIt}
              setSelectTitle={setSelectTitle}
              selectTitle={selectTitle}
              locked={locked}
              selectedDiffNode={selectedDiffNode}
              getTitleNode={getTitleNode}
              root={currentVisibleNode.root}
              manageLock={!!user?.manageLock}
              deleteNode={deleteNode}
              handleLockNode={handleLockNode}
              navigateToNode={navigateToNode}
              displaySidebar={readOnly ? undefined : displaySidebar}
              activeSidebar={activeSidebar}
              currentImprovement={currentImprovement}
              checkDuplicateTitle={checkDuplicateTitle}
              // In review the title is read only; decisions go on proposals.
              enableEdit={enableEdit && !reviewMode}
              setEnableEdit={setEnableEdit}
              handleCloseAddLinksModel={handleCloseAddLinksModel}
              onInstantTreeUpdate={onInstantTreeUpdate}
              hasComments={nodesWithComments.has(currentVisibleNode.id)}
            />

            {/* {currentVisibleNode.nodeType === "context" && (
          <StructuredProperty
            selectedDiffNode={selectedDiffNode}
            confirmIt={confirmIt}
            currentVisibleNode={currentVisibleNode}
            showListToSelect={showListToSelect}
            setSelectedProperty={setSelectedProperty}
            navigateToNode={navigateToNode}
            setSnackbarMessage={setSnackbarMessage}
            setCurrentVisibleNode={setCurrentVisibleNode}
            property={"context"}
            relatedNodes={relatedNodes}
            fetchNode={fetchNode}
            locked={locked}
            onGetPropertyValue={onGetPropertyValue}
            currentImprovement={currentImprovement}
            reviewId={reviewId}
            setReviewId={setReviewId}
            appName={appName}
          />
        )} */}
          </Box>
          {reviewMode ? (
            <ProposalReview
              currentVisibleNode={currentVisibleNode}
              relatedNodes={relatedNodes}
              fetchNode={fetchNode}
              navigateToNode={navigateToNode}
              searchWithFuse={searchWithFuse}
              appName={appName}
              user={user}
            />
          ) : skillProposal && appName ? (
            <Box sx={{ px: 3, py: 2 }}>
              <SkillFlowcharts
                key={skillProposal.id}
                proposals={[skillProposal]}
                appName={appName}
                user={user}
                dark={muiTheme.palette.mode === "dark"}
                partOptionsFor={() => []}
                activityOf={(p) => {
                  const n = relatedNodes[p.nodeId];
                  return {
                    title: n?.title || textList(p.nodeTitle)[0] || p.nodeId,
                    isNew: !n,
                  };
                }}
                exit={skillExit}
              />
            </Box>
          ) : (
            <>
              {currentVisibleNode.oNetTask &&
                currentVisibleNode.specializations.flatMap((c) => c.nodes)
                  .length <= 0 && (
                  <Paper
                    id="property-onet-task"
                    elevation={9}
                    sx={{
                      borderRadius: "30px",
                      borderBottomRightRadius: "18px",
                      borderBottomLeftRadius: "18px",
                      width: "100%",
                      maxHeight: "100%",
                      overflow: "auto",
                      position: "relative",
                      display: "flex",
                      flexDirection: "column",
                      overflowX: "hidden",
                      pb: "10px",
                      mt: "14px",
                      minHeight: "100px",
                      mb: "10px",
                    }}
                  >
                    <Box
                      sx={{
                        display: "flex",
                        alignItems: "center",
                        background: (theme: any) =>
                          theme.palette.mode === "dark" ? "#242425" : "#d0d5dd",
                        p: 3,
                        gap: "10px",
                      }}
                    >
                      {" "}
                      <Typography>O*Net Link</Typography>
                    </Box>
                    <Link
                      underline="hover"
                      onClick={async () => {
                        if (!!currentVisibleNode.oNetTask?.id) {
                          const taskDoc = await getDoc(
                            doc(
                              collection(db, "onetTasks"),
                              currentVisibleNode.oNetTask.id,
                            ),
                          );
                          const taskData = taskDoc.data();
                          if (taskData) {
                            const url = `https://www.onetonline.org/search/task/choose/${taskData["O*NET-SOC Code"]}`;

                            window.open(url, "_blank");
                          }
                        }
                      }}
                      sx={{
                        cursor: "pointer",
                        mx: "5px",
                        p: "10px",
                      }}
                    >
                      {currentVisibleNode.oNetTask.title}
                    </Link>
                  </Paper>
                )}
              <Box
                sx={{
                  display: "flex",
                  flexDirection: "column",
                  gap: "10px",
                  width: "100%",
                }}
              >
                {/* alternatives of title of the node */}
                {currentVisibleNode?.properties?.hasOwnProperty(
                  "alternatives",
                ) && (
                  <ChipsProperty
                    currentVisibleNode={currentVisibleNode}
                    property={"alternatives"}
                    relatedNodes={relatedNodes}
                    fetchNode={fetchNode}
                    locked={locked}
                    currentImprovement={currentImprovement}
                    selectedDiffNode={selectedDiffNode}
                    user={user}
                    enableEdit={enableEdit}
                    appName={appName}
                  />
                )}
                {/* description of the node */}

                <Text
                  appName={appName}
                  relatedNodes={relatedNodes}
                  fetchNode={fetchNode}
                  text={onGetPropertyValue("description") as string}
                  currentVisibleNode={currentVisibleNode}
                  property={"description"}
                  setCurrentVisibleNode={setCurrentVisibleNode}
                  locked={locked}
                  selectedDiffNode={selectedDiffNode}
                  getTitleNode={getTitleNode}
                  confirmIt={confirmIt}
                  currentImprovement={currentImprovement}
                  enableEdit={enableEdit}
                  onInstantTreeUpdate={onInstantTreeUpdate}
                />

                {/* hidden in diff view */}
                {!selectedDiffNode && (
                  <NodeCompass
                    currentVisibleNode={currentVisibleNode}
                    relatedNodes={relatedNodes}
                    onetKey={compassKey}
                    navigateToNode={navigateToNode}
                    requireModifierToZoom
                    appName={appName}
                    coveredBy={titleBarRef}
                    backTo={backHistory.backTo}
                    onBack={backHistory.goBack}
                    onOpenInNavigator={
                      onOpenInNavigator
                        ? (view) =>
                            onOpenInNavigator(currentVisibleNode.id, view)
                        : undefined
                    }
                  />
                )}

                {/* actors of the node if it's exist */}
                {currentVisibleNode?.properties?.hasOwnProperty("actor") && (
                  <StructuredProperty
                    selectedDiffNode={selectedDiffNode}
                    confirmIt={confirmIt}
                    currentVisibleNode={currentVisibleNode}
                    editStructuredProperty={editStructuredProperty}
                    setSelectedProperty={setSelectedProperty}
                    navigateToNode={navigateToNode}
                    setSnackbarMessage={setSnackbarMessage}
                    setCurrentVisibleNode={setCurrentVisibleNode}
                    property={"actor"}
                    relatedNodes={relatedNodes}
                    fetchNode={fetchNode}
                    addNodesToCache={addNodesToCache}
                    locked={locked}
                    onGetPropertyValue={onGetPropertyValue}
                    currentImprovement={currentImprovement}
                    handleCloseAddLinksModel={handleCloseAddLinksModel}
                    selectedProperty={selectedProperty}
                    setSearchValue={setSearchValue}
                    searchValue={searchValue}
                    searchResultsForSelection={searchResultsForSelection}
                    checkedItems={checkedItems}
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
                    setLoadingIds={setLoadingIds}
                    editableProperty={editableProperty}
                    setEditableProperty={setEditableProperty}
                    removedElements={removedElements}
                    setRemovedElements={setRemovedElements}
                    addedElements={addedElements}
                    setAddedElements={setAddedElements}
                    glowIds={glowIds}
                    setGlowIds={setGlowIds}
                    selectedCollection={selectedCollection}
                    enableEdit={enableEdit}
                    appName={appName}
                    onInstantTreeUpdate={onInstantTreeUpdate}
                  />
                )}
                {/* specializations and generalizations*/}
                <Stack
                  direction={width < 1050 ? "column" : "row"}
                  sx={{
                    gap: 3,
                  }}
                >
                  {["generalizations", "specializations"]
                    .filter(
                      (property) =>
                        property !== "specializations" ||
                        hasRegularSpecializations ||
                        !hasONetSpecializations,
                    )
                    .map((property, index) => (
                      <StructuredProperty
                        key={property + index}
                        specializationsView={
                          property === "specializations" ? "regular" : "all"
                        }
                        confirmIt={confirmIt}
                        selectedDiffNode={selectedDiffNode}
                        currentVisibleNode={currentVisibleNode}
                        editStructuredProperty={editStructuredProperty}
                        setSelectedProperty={setSelectedProperty}
                        navigateToNode={navigateToNode}
                        setSnackbarMessage={setSnackbarMessage}
                        setCurrentVisibleNode={setCurrentVisibleNode}
                        property={property}
                        relatedNodes={relatedNodes}
                        fetchNode={fetchNode}
                        addNodesToCache={addNodesToCache}
                        locked={locked}
                        onGetPropertyValue={onGetPropertyValue}
                        currentImprovement={currentImprovement}
                        handleCloseAddLinksModel={handleCloseAddLinksModel}
                        selectedProperty={selectedProperty}
                        setSearchValue={setSearchValue}
                        searchValue={searchValue}
                        searchResultsForSelection={searchResultsForSelection}
                        checkedItems={checkedItems}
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
                        setLoadingIds={setLoadingIds}
                        editableProperty={editableProperty}
                        setEditableProperty={setEditableProperty}
                        removedElements={removedElements}
                        setRemovedElements={setRemovedElements}
                        addedElements={addedElements}
                        setAddedElements={setAddedElements}
                        glowIds={glowIds}
                        setGlowIds={setGlowIds}
                        selectedCollection={selectedCollection}
                        enableEdit={enableEdit}
                        appName={appName}
                        onInstantTreeUpdate={onInstantTreeUpdate}
                      />
                    ),
                  )}
                </Stack>
                {/* O*NET tasks under this node, below its two link lists */}
                {hasONetSpecializations && (
                  <StructuredProperty
                    confirmIt={confirmIt}
                    selectedDiffNode={selectedDiffNode}
                    currentVisibleNode={currentVisibleNode}
                    editStructuredProperty={editStructuredProperty}
                    setSelectedProperty={setSelectedProperty}
                    navigateToNode={navigateToNode}
                    setSnackbarMessage={setSnackbarMessage}
                    setCurrentVisibleNode={setCurrentVisibleNode}
                    property={"specializations"}
                    specializationsView="onet"
                    relatedNodes={relatedNodes}
                    fetchNode={fetchNode}
                    addNodesToCache={addNodesToCache}
                    locked={locked}
                    onGetPropertyValue={onGetPropertyValue}
                    currentImprovement={currentImprovement}
                    handleCloseAddLinksModel={handleCloseAddLinksModel}
                    selectedProperty={selectedProperty}
                    setSearchValue={setSearchValue}
                    searchValue={searchValue}
                    searchResultsForSelection={searchResultsForSelection}
                    checkedItems={checkedItems}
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
                    setLoadingIds={setLoadingIds}
                    editableProperty={editableProperty}
                    setEditableProperty={setEditableProperty}
                    removedElements={removedElements}
                    setRemovedElements={setRemovedElements}
                    addedElements={addedElements}
                    setAddedElements={setAddedElements}
                    glowIds={glowIds}
                    setGlowIds={setGlowIds}
                    selectedCollection={selectedCollection}
                    enableEdit={enableEdit}
                    appName={appName}
                    onInstantTreeUpdate={onInstantTreeUpdate}
                  />
                )}
                {/* isPartOf and isPartOf*/}
                <Stack
                  mt={1}
                  direction={width < 1050 ? "column" : "row"}
                  sx={{
                    gap: 3,
                  }}
                >
                  {["isPartOf", "parts"].map((property, index) => (
                    <StructuredProperty
                      key={property + index}
                      confirmIt={confirmIt}
                      selectedDiffNode={selectedDiffNode}
                      currentVisibleNode={currentVisibleNode}
                      editStructuredProperty={editStructuredProperty}
                      setSelectedProperty={setSelectedProperty}
                      navigateToNode={navigateToNode}
                      setSnackbarMessage={setSnackbarMessage}
                      setCurrentVisibleNode={setCurrentVisibleNode}
                      property={property}
                      relatedNodes={relatedNodes}
                      fetchNode={fetchNode}
                      addNodesToCache={addNodesToCache}
                      locked={locked}
                      onGetPropertyValue={onGetPropertyValue}
                      currentImprovement={currentImprovement}
                      cloneNode={cloneNode}
                      handleCloseAddLinksModel={handleCloseAddLinksModel}
                      selectedProperty={selectedProperty}
                      setSearchValue={setSearchValue}
                      searchValue={searchValue}
                      searchResultsForSelection={searchResultsForSelection}
                      checkedItems={checkedItems}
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
                      setLoadingIds={setLoadingIds}
                      editableProperty={editableProperty}
                      setEditableProperty={setEditableProperty}
                      removedElements={removedElements}
                      setRemovedElements={setRemovedElements}
                      addedElements={addedElements}
                      setAddedElements={setAddedElements}
                      glowIds={glowIds}
                      setGlowIds={setGlowIds}
                      selectedCollection={selectedCollection}
                      enableEdit={enableEdit}
                      appName={appName}
                      onInstantTreeUpdate={onInstantTreeUpdate}
                    />
                  ))}
                </Stack>

                {(user.claims.flowChart || development) &&
                  currentVisibleNode.nodeType === "activity" &&
                  !appName && (
                    <NodeActivityFlow
                      node={currentVisibleNode}
                      relatedNodes={relatedNodes}
                      fetchNode={fetchNode}
                      confirmIt={confirmIt}
                    />
                  )}

                {/* rest of the properties in the NodeBody*/}
                <NodeBody
                  currentVisibleNode={currentVisibleNode}
                  setCurrentVisibleNode={setCurrentVisibleNode}
                  showListToSelect={editStructuredProperty}
                  navigateToNode={navigateToNode}
                  setSnackbarMessage={setSnackbarMessage}
                  setSelectedProperty={setSelectedProperty}
                  relatedNodes={relatedNodes}
                  fetchNode={fetchNode}
                  locked={locked}
                  selectedDiffNode={selectedDiffNode}
                  getTitleNode={getTitleNode}
                  confirmIt={confirmIt}
                  onGetPropertyValue={onGetPropertyValue}
                  currentImprovement={currentImprovement}
                  handleCloseAddLinksModel={handleCloseAddLinksModel}
                  selectedProperty={selectedProperty}
                  setSearchValue={setSearchValue}
                  searchValue={searchValue}
                  searchResultsForSelection={searchResultsForSelection}
                  checkedItems={checkedItems}
                  setCheckedItems={setCheckedItems}
                  setCheckedItemsCopy={setCheckedItemsCopy}
                  checkedItemsCopy={checkedItemsCopy}
                  handleCloning={handleCloning}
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
                  setLoadingIds={setLoadingIds}
                  editableProperty={editableProperty}
                  setEditableProperty={setEditableProperty}
                  removedElements={removedElements}
                  setRemovedElements={setRemovedElements}
                  addedElements={addedElements}
                  setAddedElements={setAddedElements}
                  glowIds={glowIds}
                  setGlowIds={setGlowIds}
                  selectedCollection={selectedCollection}
                  storage={storage}
                  enableEdit={enableEdit}
                  appName={appName}
                  deleteProperty={deleteProperty}
                />
              </Box>{" "}
            </>
          )}
        </>
      )}
      {ConfirmDialog}
    </Box>
  );
};

export default Node;
