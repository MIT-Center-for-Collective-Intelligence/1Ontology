import React, { useEffect, useRef, useState } from "react";
import { Box, Divider, Typography, useTheme } from "@mui/material";
import MarkdownRender from "./MarkdownRender";
import YjsEditor from "../YJSEditor/YjsEditor";
import MarkdownToolbar from "./MarkdownToolbar";
import Quill from "quill";

interface MarkdownEditorProps {
  content: {
    text: string;
    property: string;
    structured: boolean;
  };
  mode: {
    isPreview: boolean;
  };
  editor: {
    autoFocus: boolean;
    cursorPosition: any;
    checkDuplicateTitle: Function;
  };
  collaborationData: {
    fullName: string;
    /** The signed-in user's uname: their cursor's colour and history entries. */
    username: string;
    nodeId: string;
  };
  setEditorContent: any;
  placeholder?: string;
}

const MarkdownEditor: React.FC<MarkdownEditorProps> = ({
  content,
  mode,
  editor,
  collaborationData,
  setEditorContent,
  placeholder,
}) => {
  const theme = useTheme();
  const editorRef = useRef<Quill | null>(null);
  const previousModeRef = useRef(mode.isPreview);
  const [selection, setSelection] = useState<{
    index: number;
    length: number;
  } | null>(null);

  const handleEditorReady = (textEditor: Quill) => {
    editorRef.current = textEditor;

    // Add selection change handler
    textEditor.on("selection-change", (range) => {
      if (range) {
        setSelection(range);
      }
    });

    if (previousModeRef.current && !mode.isPreview) {
      setTimeout(() => {
        if (editorRef.current) {
          editorRef.current.focus();

          // Restore previous selection if it exists, otherwise select end of content
          if (selection) {
            editorRef.current.setSelection(selection.index, selection.length);
          } else {
            const length = editorRef.current.getText().length;
            editorRef.current.setSelection(length, 0);
          }

          // Update selection after a brief delay
          setTimeout(() => {
            if (editorRef.current) {
              editorRef.current.focus();
              const currentLength = editorRef.current.getText().length;
              editorRef.current.setSelection(currentLength, 0);
            }
          }, 0);
        }
      }, 100);
    }
  };

  // Track mode changes
  useEffect(() => {
    // Store current selection before mode change
    if (editorRef.current && mode.isPreview) {
      const currentSelection = editorRef.current.getSelection();
      if (currentSelection) {
        setSelection(currentSelection);
      }
    }
    previousModeRef.current = mode.isPreview;
  }, [mode.isPreview]);

  return (
    <Box sx={{ width: "100%" }}>
      {mode.isPreview && content.property !== "title" ? (
        <Box
          sx={{
            p: 3,
            userSelect: "text",
            WebkitUserSelect: "text",
            MozUserSelect: "text",
          }}
        >
          <MarkdownRender text={content.text} />
        </Box>
      ) : (
        <>
          {content.property !== "title" && (
            <MarkdownToolbar editor={editorRef.current} selection={selection} />
          )}

          <Box
            sx={{
              p: 0.5,
              bgcolor:
                theme.palette.mode === "dark"
                  ? "rgba(18, 18, 18, 0.2)"
                  : "rgba(0, 0, 0, 0.02)",
            }}
          >
            <YjsEditor
              fullname={collaborationData.fullName}
              username={collaborationData.username}
              property={content.property}
              nodeId={collaborationData.nodeId}
              structured={content.structured}
              autoFocus={editor.autoFocus}
              cursorPosition={editor.cursorPosition}
              checkDuplicateTitle={editor.checkDuplicateTitle}
              onEditorReady={handleEditorReady}
              setEditorContent={setEditorContent}
              fallbackContent={content.text}
              placeholder={placeholder}
            />
          </Box>

          {content.property !== "title" && !!content.text.trim() && (
            <>
              <Box>
                <Divider
                  sx={{
                    borderColor:
                      theme.palette.mode === "dark"
                        ? "rgba(255, 255, 255, 0.12)"
                        : "rgba(0, 0, 0, 0.12)",
                  }}
                />
                <Typography
                  variant="caption"
                  sx={{
                    display: "block",
                    ml: 3,
                    mt: 1,
                    mb: 1,
                    color: theme.palette.text.secondary,
                    fontSize: "0.75rem",
                    fontWeight: 600,
                    userSelect: "none",
                  }}
                >
                  Preview
                </Typography>
              </Box>

              <Box sx={{ pt: 0 }}>
                <Box
                  sx={{
                    p: 3,
                    bgcolor:
                      theme.palette.mode === "dark"
                        ? "rgba(18, 18, 18, 0.4)"
                        : "rgba(0, 0, 0, 0.03)",
                  }}
                >
                  <MarkdownRender text={content.text} />
                </Box>
              </Box>
            </>
          )}
        </>
      )}
    </Box>
  );
};

export default MarkdownEditor;
