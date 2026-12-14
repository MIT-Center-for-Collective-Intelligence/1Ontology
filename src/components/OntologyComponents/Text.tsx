import React, {
  useEffect,
  useState,
  useCallback,
  useMemo,
} from "react";
import {
  Box,
  Button,
  IconButton,
  Paper,
  Slide,
  Switch,
  TextField,
  Tooltip,
  Typography,
} from "@mui/material";

import {
  getDoc,
  collection,
  doc,
  updateDoc,
  getDocs,
  query,
  where,
  getFirestore,
  onSnapshot,
} from "firebase/firestore";
import { useTheme } from "@emotion/react";
import { INode } from "@components/types/INode";
import { NODES } from "@components/lib/firestoreClient/collections";
import {
  updateInheritance,
  updatePropertyOf,
} from "@components/lib/utils/helpers";
import { diffWords, diffLines } from "diff"; // Using diffLines for line-by-line diff
import {
  capitalizeFirstLetter,
  getTooltipHelper as getTooltipHelper,
  lowercaseFirstLetter,
} from "@components/lib/utils/string.utils";
import ManageNodeButtons from "./ManageNodeButtons";
import { DISPLAY } from "@components/lib/CONSTANTS";
import { useAuth } from "../context/AuthContext";
import SelectInheritance from "../SelectInheritance/SelectInheritance";
import MarkdownRender from "../Markdown/MarkdownRender";
import PropertyContributors from "../StructuredProperty/PropertyContributors";
import EditIcon from "@mui/icons-material/Edit";
import EditOffIcon from "@mui/icons-material/EditOff";
import MarkdownEditor from "../Markdown/MarkdownEditor";
import EditProperty from "../AddPropertyForm/EditProperty";
import InheritanceDetailsPanel from "../StructuredProperty/InheritanceDetailsPanel";
import PartInheritanceModeButton, {
  InheritanceMode,
} from "../Common/PartInheritanceModeButton";
import { setPropertyInheritanceMode } from "@components/lib/utils/propertyInheritanceMode";
import { useReviewMode } from "../Review/ReviewModeContext";
// import YjsEditor from "../YJSEditor/YjsEditor";

type ITextProps = {
  currentVisibleNode: INode;
  setCurrentVisibleNode: Function;
  property: string;
  text: string; // Real-time text from WebSocket
  confirmIt: any;
  relatedNodes: { [id: string]: INode };
  fetchNode: (nodeId: string) => Promise<INode | null>;
  setSelectTitle?: any;
  selectTitle?: any;
  locked: boolean;
  selectedDiffNode: any;
  getTitleNode: any;
  root?: any;
  manageLock?: any;
  deleteNode?: any;
  handleLockNode?: any;
  navigateToNode?: any;
  displaySidebar?: Function;
  activeSidebar?: any;
  structured?: boolean;
  currentImprovement: any;
  checkDuplicateTitle?: any;
  sx?: any;
  setEnableEdit?: any;
  enableEdit: any;
  appName?: string;
  modifyProperty?: Function;
  deleteProperty?: Function;
  handleCloseAddLinksModel?: any;
  onInstantTreeUpdate?: (updateFn: (treeData: any[]) => any[]) => void;
  placeholder?: string;
  hasComments?: boolean;
};

const Text = ({
  currentVisibleNode,
  property,
  text, // Real-time text prop from firestore snapshot
  confirmIt,
  setSelectTitle,
  selectTitle,
  locked,
  selectedDiffNode,
  getTitleNode,
  root,
  manageLock,
  deleteNode,
  handleLockNode,
  navigateToNode,
  displaySidebar,
  activeSidebar,
  relatedNodes,
  fetchNode,
  structured = false,
  currentImprovement,
  checkDuplicateTitle,
  sx,
  setEnableEdit,
  enableEdit,
  appName,
  modifyProperty,
  deleteProperty,
  handleCloseAddLinksModel,
  onInstantTreeUpdate,
  placeholder,
  hasComments = false,
}: ITextProps) => {
  const db = getFirestore();
  const theme: any = useTheme();
  const reviewMode = useReviewMode();
  const [editorContent, setEditorContent] = useState(text); // Local state to manage text
  const [error, setError] = useState("");
  const [isEditing, setIsEditing] = useState(false); // State to check if user is editing
  const [{ user }] = useAuth();
  const [autoFocus] = useState(false);
  const [cursorPosition] = useState<number | null>(null);
  // const [isPreviewMode, setIsPreviewMode] = useState(false);

  const currentImprovementChange = useMemo(() => {
    if (currentImprovement?.newNode || !currentImprovement) return null;

    if (currentImprovement?.modifiedProperty === property) {
      return currentImprovement.detailsOfChange;
    }
    return null;
  }, [currentImprovement]);

  const [editProperty, setEditProperty] = useState("");
  const [newPropertyValue, setNewPropertyValue] = useState("");
  const [aiPeer, setAiPeer] = useState({ on: false, waiting: false });

  useEffect(() => {
    if (
      property !== "title" ||
      (user?.uname !== "1man" && user?.uname !== "ouhrac")
    ) {
      return;
    }
    const usersQuery = query(
      collection(db, "aiPeerLogs"),
      where("__name__", "==", "1man"),
    );
    const unsubscribe = onSnapshot(usersQuery, (snapshot) => {
      setAiPeer(() => {
        const change = snapshot.docChanges()[0];
        if (change) {
          const doc = change.doc;
          const data = doc.data();
          return {
            on: data?.aiPeer === "started",
            waiting: !!data?.waitingAIPeer,
          };
        }
        return { on: false, waiting: false };
      });
    });

    return () => unsubscribe();
  }, [relatedNodes]);

  // // Maintain focus after inheritance change
  // useEffect(() => {
  //   if (focusAfterSaveRef.current && textAreaRef.current) {
  //     textAreaRef.current.focus(); // Refocus after re-render
  //     focusAfterSaveRef.current = false; // Reset
  //   }
  // }, [currentVisibleNode.inheritance[property]?.ref]);

  useEffect(() => {
    if (!isEditing) {
      setEditorContent(text);
    }
  }, [text, isEditing]);

  const handleDeleteProperty = useCallback(() => {
    if (deleteProperty) {
      deleteProperty(property);
    }
  }, [property]);

  // useEffect(() => {
  //   setError("");
  //   if (selectTitle) {
  //     textAreaRef.current.focus();
  //     setEditorContent("");
  //   } else {
  //     if (textAreaRef.current) {
  //       textAreaRef.current.blur();
  //     }
  //   }
  // }, [currentVisibleNode?.id]);

  const renderDiff = (previousValue: string, newValue: string) => {
    try {
      /*       const diffContent = diffWords(previousValue, newValue);
      const lines = diffLines(previousValue, newValue); */

      return (
        <div>
          <div style={{ color: "red", textDecoration: "line-through" }}>
            {previousValue}
          </div>
          <div style={{ color: "green" }}>{newValue}</div>
        </div>
      );
      /*   return diffContent.map((line, index) => (
        <div key={uuidv4()}>
          <span
            style={{
              fontSize: property === "title" ? "29px" : "19px",
              color: line.added ? "green" : line.removed ? "red" : "",
              textDecoration: line.removed ? "line-through" : "none",
            }}
          >
            {line.value}
          </span>
        </div>
      )); */
    } catch (error) {
      return (
        <div>
          <div style={{ color: "red", textDecoration: "line-through" }}>
            {previousValue}
          </div>
          <div style={{ color: "green" }}>{newValue}</div>
        </div>
      );
    }
  };

  const backgroundColor = useMemo(() => {
    if (
      (selectedDiffNode?.changeType === "delete node" ||
        !!currentImprovement?.deleteNode) &&
      property === "title"
    ) {
      return "red";
    }

    if (
      (selectedDiffNode?.changeType === "add node" ||
        !!currentImprovement?.newNode) &&
      property === "title"
    ) {
      return theme.palette.mode === "dark" ? "green" : "#4ccf37";
    }

    return theme.palette.mode === "dark" ? "#242425" : "#d0d5dd";
  }, [
    selectedDiffNode?.changeType,
    currentImprovement?.deleteNode,
    currentImprovement?.newNode,
    property,
    theme.palette.mode,
  ]);

  return (
    // <Slide
    //   direction="up"
    //   in={true}
    //   mountOnEnter
    //   unmountOnExit
    //   timeout={500}
    //   style={{ pointerEvents: "auto" }}
    // >
    <Paper
      id={`property-${property}`}
      elevation={9}
      sx={{
        borderRadius: "20px",
        /*         minWidth: "500px", */
        width: "100%",
        /*         border: structured ? "1px solid white" : "", */
        border:
          selectedDiffNode?.changeDetails?.addedProperty === property
            ? selectedDiffNode?.changeType === "add property"
              ? "3px solid #4ccf37"
              : selectedDiffNode?.changeType === "remove property"
                ? "3px solid rgb(224, 8, 11)"
                : ""
            : "",

        ...sx,
      }}
    >
      {!structured && (
        <Box
          sx={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            textAlign: "center",
            background: backgroundColor,
            p: 3,
            pb: 1.5,
            borderTopRightRadius: property !== "title" ? "18px" : "",
            borderTopLeftRadius: property !== "title" ? "18px" : "",
          }}
        >
          <Box sx={{ display: "flex", alignItems: "center", gap: 1 }}>
            {editProperty === property ? (
              <EditProperty
                value={newPropertyValue}
                onChange={setNewPropertyValue}
                onSave={() => {
                  if (modifyProperty) {
                    modifyProperty({
                      newValue: newPropertyValue,
                      previousValue: property,
                    });
                  }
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
                      enableEdit &&
                      modifyProperty &&
                      property !== "reason_for_most_efficiently_performed_by"
                        ? {
                            border: "2px solid orange",
                            borderRadius: "15px",
                            pr: "15px",
                            cursor: "pointer",
                            backgroundColor: "gray",
                          }
                        : {},
                    "&:hover .edit-icon":
                      enableEdit &&
                      modifyProperty &&
                      property !== "reason_for_most_efficiently_performed_by"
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
                  {selectedDiffNode?.modifiedProperty === property &&
                  selectedDiffNode.changeType === "edit property" ? (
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
                      <Typography
                        sx={{
                          fontSize: "20px",
                          fontWeight: 500,
                          fontFamily: "Roboto, sans-serif",
                          color: "red",
                          textDecoration: "line-through",
                        }}
                      >
                        {selectedDiffNode.previousValue}
                      </Typography>
                      <Typography
                        sx={{
                          fontSize: "20px",
                          fontWeight: 500,
                          fontFamily: "Roboto, sans-serif",
                          color: "green",
                        }}
                      >
                        {selectedDiffNode.newValue}
                      </Typography>
                    </Box>
                  ) : (
                    <Typography
                      sx={{
                        fontSize: "20px",
                        fontWeight: 500,
                        fontFamily: "Roboto, sans-serif",
                        padding: "4px",
                      }}
                    >
                      {capitalizeFirstLetter(
                        DISPLAY[property] ? DISPLAY[property] : property,
                      )}
                    </Typography>
                  )}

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
              property !== "title" &&
              property !== "ONetID" &&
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
          </Box>

          <Box
            sx={{
              display: "flex",
              flexWrap: "wrap",
              ml: "auto",
              gap: "10px",
              alignItems: "center",
              minWidth: 0,
            }}
          >
            {selectedDiffNode &&
              selectedDiffNode.changeType === "delete node" &&
              property === "title" && (
                <Typography sx={{ mx: "5px", fontWeight: "bold" }}>
                  DELETED NODE
                </Typography>
              )}
            <PropertyContributors
              currentVisibleNode={currentVisibleNode}
              property={property}
            />
            {currentVisibleNode.inheritance?.[property]?.ref && (
              <Typography
                sx={{
                  fontSize: "14px",
                  ml: "9px",
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  maxWidth: { xs: "140px", sm: "200px", md: "300px" },
                  flexShrink: 1,
                }}
                title={`Inherited from "${getTitleNode(
                  currentVisibleNode.inheritance[property].ref || "",
                )}"`}
              >
                {'(Inherited from "'}
                {getTitleNode(
                  currentVisibleNode.inheritance[property].ref || "",
                )}
                {'")'}
              </Typography>
            )}
            {property === "title" &&
              !selectedDiffNode &&
              displaySidebar &&
              !currentImprovement && (
                <ManageNodeButtons
                  locked={locked}
                  lockedInductor={!!currentVisibleNode.locked}
                  root={root}
                  manageLock={manageLock}
                  deleteNode={deleteNode}
                  getTitleNode={getTitleNode}
                  handleLockNode={handleLockNode}
                  navigateToNode={navigateToNode}
                  displaySidebar={displaySidebar}
                  activeSidebar={activeSidebar}
                  unclassified={!!currentVisibleNode.unclassified}
                  setEnableEdit={setEnableEdit}
                  enableEdit={enableEdit}
                  handleCloseAddLinksModel={handleCloseAddLinksModel}
                  user={user}
                  aiPeer={aiPeer}
                  hasComments={hasComments}
                  appName={appName}
                  hideEditToggle={!!currentVisibleNode.oNetTask}
                  viewOntologyHref={
                    reviewMode ? `#${currentVisibleNode.id}` : undefined
                  }
                />
              )}{" "}
            {enableEdit &&
              property !== "title" &&
              property !== "description" &&
              deleteProperty && (
                <Tooltip title={"Delete property"} placement="top">
                  <Button
                    variant="outlined"
                    color="error"
                    sx={{ borderRadius: "25px" }}
                    onClick={handleDeleteProperty}
                  >
                    Delete Property
                  </Button>
                </Tooltip>
              )}
            {/*{!locked && property !== "title" && property !== "ONetID" && (
              <Box
                sx={{
                  display: "flex",
                  alignItems: "center",
                  gap: 1,
                }}
              >
                <Tooltip
                  title={isPreviewMode ? "Enter edit mode" : "Exit edit mode"}
                >
                  <IconButton
                    onClick={() => setIsPreviewMode(!isPreviewMode)}
                    sx={{
                      color: (theme) =>
                        !isPreviewMode
                          ? theme.palette.primary.main
                          : theme.palette.mode === "dark"
                            ? "rgba(255, 255, 255, 1)"
                            : "rgba(0, 0, 0, 0.5)",
                      "&:hover": {
                        backgroundColor: (theme) =>
                          theme.palette.mode === "dark"
                            ? "rgba(255, 255, 255, 0.08)"
                            : "rgba(0, 0, 0, 0.04)",
                      },
                      display: !enableEdit ? "none" : "block",
                    }}
                  >
                    {isPreviewMode ? (
                      <EditIcon fontSize="small" />
                    ) : (
                      <EditOffIcon fontSize="small" />
                    )}
                  </IconButton>
                </Tooltip>
              </Box>
            )} */}
            {property !== "title" &&
              property !== "ONetID" &&
              !currentImprovement &&
              !currentVisibleNode.unclassified &&
              currentVisibleNode.inheritance?.[property] && (
                <SelectInheritance
                  currentVisibleNode={currentVisibleNode}
                  property={property}
                  nodes={relatedNodes}
                  enableEdit={enableEdit}
                />
              )}
          </Box>
        </Box>
      )}
      <Typography color="red" sx={{ pl: "5px" }}>
        {error}
      </Typography>
      {!!currentVisibleNode.unclassified ||
      currentImprovement?.newNode ||
      locked ||
      (selectedDiffNode &&
        (selectedDiffNode.modifiedProperty !== property || structured)) ||
      ((currentVisibleNode.unclassified || !enableEdit) &&
        selectedDiffNode?.modifiedProperty !== property &&
        property === "title") ? (
        <Typography
          sx={{
            fontSize: property === "title" ? "25px" : "19px",
            p: "19px",
            userSelect: "text",
            WebkitUserSelect: "text",
            MozUserSelect: "text",
            ...(reviewMode && property === "title"
              ? { fontSize: "24px", fontWeight: 600 }
              : {}),
          }}
        >
          {reviewMode && property === "title" && (
            <Box
              component="span"
              sx={{
                display: "block",
                mb: "2px",
                color: "primary.main",
                fontSize: "13px",
                fontWeight: 600,
                lineHeight: "20px",
                userSelect: "none",
              }}
            >
              Reviewing proposals for
            </Box>
          )}
          {text}
        </Typography>
      ) : (
        <>
          {currentImprovementChange && !currentImprovement.implemented ? (
            <Box sx={{ p: 3 }}>
              <Typography sx={{ color: "red", textDecoration: "line-through" }}>
                {currentImprovementChange.previousValue}
              </Typography>
              <Typography sx={{ color: "green" }}>
                {currentImprovementChange.newValue}
              </Typography>
            </Box>
          ) : selectedDiffNode &&
            selectedDiffNode.modifiedProperty === property &&
            selectedDiffNode.changeType === "change text" ? (
            <Box sx={{ p: "10px", borderRadius: "5px" }}>
              <Box sx={{ display: "flow", gap: "3px", p: "14px" }}>
                {renderDiff(
                  selectedDiffNode.previousValue,
                  selectedDiffNode.newValue,
                )}
              </Box>
            </Box>
          ) : (
            <MarkdownEditor
              content={{
                text: editorContent,
                property: property,
                structured: structured,
              }}
              mode={{
                isPreview: !enableEdit,
              }}
              editor={{
                autoFocus: autoFocus,
                cursorPosition: cursorPosition,
                checkDuplicateTitle: checkDuplicateTitle,
              }}
              collaborationData={{
                fullName: `${user?.fName} ${user?.lName}`,
                username: user?.uname || "",
                nodeId: currentVisibleNode?.id,
              }}
              setEditorContent={setEditorContent}
              placeholder={placeholder}
            />
          )}
        </>
      )}
      <InheritanceDetailsPanel
        property={property}
        currentVisibleNode={currentVisibleNode}
        relatedNodes={relatedNodes}
        fetchNode={fetchNode}
      />
    </Paper>
    // </Slide>
  );
};

export default Text;
