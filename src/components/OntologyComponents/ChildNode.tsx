/* 
## Overview

The `ChildNode` component is a React component that displays a child node within a larger ontology structure. It provides functionality for navigating to the child node, updating the user's current path within the ontology, and deleting the child node from the ontology.

## Props

The component accepts the following props:

- `child`: An object representing the child node to be displayed.
- `currentVisibleNode`: The currently visible node in the ontology.
- `sx`: An object containing style properties to be applied to the component.
- `type`: A string representing the type of the child node (e.g., "specializations").
- `setCurrentVisibleNode`: A function to update the state of the currently visible node.
- `setSnackbarMessage`: A function to display a message in a snackbar/notification.
- `category`: A string representing the category of the child node.
- `ontologyPath`: An array representing the path of nodes leading to the current node.
- `updateUserDoc`: A function to update the user's document with the new ontology path.
- `recordLogs`: A function to record logs for certain actions.
- `updateInheritance`: A function to update the inheritance of nodes.

## Functions


### removeChildNode

This function removes a child node from the given node's children. It iterates over the types and categories of children and removes the child node if it is found.

### deleteSubOntologyEditable

This asynchronous function is triggered when the user clicks the "Delete" button. It confirms the deletion with the user and, upon confirmation, deletes the child node from the ontology. It handles the deletion of the node from the Firestore database and updates the inheritance if necessary. It also records the deletion action in the logs.

## Rendering

The component renders a `Box` containing a `Link` and a `Button` within a `Tooltip`. The `Link` allows the user to navigate to the child node, and the `Button` provides the option to delete the child node. A `ConfirmDialog` is also included to confirm deletion actions.

## Usage

The `ChildNode` component is used within a larger application that manages an ontology structure. It is likely part of a list or tree view where each node can have child nodes. The component allows users to interact with these child nodes by navigating to them or removing them from the ontology.

## Example

```jsx
<ChildNode
  child={someChildNode}
  currentVisibleNode={currentNode}
  sx={{ margin: '10px' }}
  type="specializations"
  setCurrentVisibleNode={handleSetCurrentVisibleNode}
  setSnackbarMessage={handleSetSnackbarMessage}
  category="SomeCategory"
  ontologyPath={currentPath}
  recordLogs={handleRecordLogs}
  updateInheritance={handleUpdateInheritance}
/>
```

In this example, `ChildNode` is used to display a child node with the given properties and functions to handle various interactions.

## Notes

- The component assumes that the `NODES` collection and the necessary Firestore functions are correctly set up and available.
- The `useConfirmDialog` hook is used to manage confirmation dialogs for deletion actions.
- The component makes use of Material-UI components (`Box`, `Button`, `Link`, `Tooltip`) for styling and interaction.
- Error handling is implemented in the `deleteSubOntologyEditable` function, but it is important to ensure that proper error handling is in place throughout the application.
- The component does not directly mutate the state but uses provided functions to handle state changes, ensuring a unidirectional data flow.
 */
import { NODES } from " @components/lib/firestoreClient/collections";
import useConfirmDialog from " @components/lib/hooks/useConfirmDialog";
import { INode, INodePath, IChildNode } from " @components/types/INode";
import { Box, Button, Link, Tooltip } from "@mui/material";
import {
  collection,
  doc,
  getDoc,
  getFirestore,
  updateDoc,
} from "firebase/firestore";

type ISubOntologyProps = {
  child: IChildNode;
  currentVisibleNode: INode;
  sx: { [key: string]: any };
  type: string;
  setCurrentVisibleNode: (currentVisibleNode: any) => void;
  setSnackbarMessage: (message: any) => void;
  category: string;
  recordLogs: (logs: any) => void;
  updateInheritance: (parameters: {
    updatedNode: INode;
    updatedField: string;
    type: "children" | "plainText";
    newValue: any;
    ancestorTitle: string;
  }) => void;
  navigateToNode: (nodeID: string) => void;
};

const ChildNode = ({
  child,
  sx,
  type,
  currentVisibleNode,
  category,
  recordLogs,
  updateInheritance,
  navigateToNode,
}: ISubOntologyProps) => {
  const db = getFirestore();
  const { confirmIt, ConfirmDialog } = useConfirmDialog();
  const handleNavigateToNode = () => {
    navigateToNode(child.id);
  };
  const removeChildNode = (nodeData: INode) => {
    for (let category in nodeData.specializations || {}) {
      if ((nodeData.specializations[category] || []).length > 0) {
        const specializationIdx = nodeData.specializations[category].findIndex(
          (specialization: { id: string; title: string }) =>
            specialization.id === child.id
        );
        if (specializationIdx !== -1) {
          nodeData.specializations[category].splice(specializationIdx, 1);
        }
      }
    }
  };
  const deleteChildNode = async () => {
    try {
      const message =
        type === "specializations"
          ? "delete this node"
          : `remove this item from the list?`;
      if (
        await confirmIt(
          `Are you sure you want ${message}`,
          `${type === "specializations" ? "Delete" : "Remove"}`,
          "Keep"
        )
      ) {
        const nodeDoc = await getDoc(
          doc(collection(db, NODES), currentVisibleNode.id)
        );
        if (nodeDoc.exists()) {
          const nodeData = nodeDoc.data() as INode;
          const specializationIdx = (
            nodeData?.specializations[category] || []
          ).findIndex((sub: any) => sub.id === child.id);
          if (specializationIdx !== -1) {
            nodeData.specializations[category].splice(specializationIdx, 1);
          }
          const childDoc = await getDoc(doc(collection(db, NODES), child.id));

          if (childDoc.exists()) {
            const childData = childDoc.data() as INode;
            const generalizations = childData?.generalizations || [];
            //remove the node from the list of specializations of it's parents (generalizations)
            if (type === "specializations") {
              for (let { id: parent } of Object.values(
                generalizations
              ).flat()) {
                const parentNodeDoc = await getDoc(
                  doc(collection(db, NODES), parent)
                );
                if (parentNodeDoc.exists()) {
                  const parentNodeData = {
                    id: parentNodeDoc.id,
                    ...parentNodeDoc.data(),
                  } as INode;
                  removeChildNode(parentNodeData);
                  await updateDoc(parentNodeDoc.ref, parentNodeData);
                }
              }
            }

            if (type === "specializations") {
              await updateDoc(childDoc.ref, { deleted: true });
            }
            /*if (type !== "specializations") {
              updateInheritance({
                updatedNode: { ...nodeData, id: nodeDoc.id },
                updatedField: type,
                type: "children",
                newValue: nodeData.specializations,
                ancestorTitle: nodeData.title,
              });
            } */
            recordLogs({
              action: "Deleted a field",
              field: childData.title,
              node: nodeDoc.id,
            });
          }

          await updateDoc(nodeDoc.ref, nodeData);
        }
        // setCurrentVisibleNode((currentVisibleNode: any) => {
        //   const _openOntology: any = { ...currentVisibleNode };
        //   const subOntologyIdx = _openOntology.specializations.findIndex((sub: any) => sub.id === child.id);
        //   if (subOntologyIdx !== -1) {
        //     _openOntology.specializations.splice(subOntologyIdx, 1);
        //   }
        //   return _openOntology;
        // });
      }
    } catch (error) {
      console.error(error);
      await confirmIt(
        `There is an issue with deleting the node, please try again.`,
        `Ok`,
        ""
      );
    }
  };

  return (
    <Box key={child.id} sx={{ ...sx }}>
      <Box key={child.id} style={{ display: "flex", alignItems: "center" }}>
        <Link
          underline="hover"
          onClick={handleNavigateToNode}
          sx={{
            cursor: "pointer",
            color: (theme) =>
              theme.palette.mode === "dark"
                ? theme.palette.common.gray50
                : theme.palette.common.notebookMainBlack,
          }}
        >
          {" "}
          {child.title}
        </Link>
        <Button onClick={deleteChildNode}>Delete</Button>
      </Box>

      {ConfirmDialog}
    </Box>
  );
};

export default ChildNode;
