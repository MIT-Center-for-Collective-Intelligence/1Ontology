import dynamic from "next/dynamic";
import React from "react";

const YjsEditorWrapper = dynamic(() => import("./YjsEditorWrapper"), {
  ssr: false,
});

/** The collaborative text editor, loaded in the browser only. */
const YjsEditor = (props: {
  fullname: string;
  username: string;
  property: string;
  nodeId: string;
  structured: boolean;
  checkDuplicateTitle: Function;
  autoFocus: boolean;
  cursorPosition: number | null;
  onEditorReady?: (editor: any) => void;
  setEditorContent: any;
  fallbackContent?: string;
  placeholder?: string;
}) => <YjsEditorWrapper {...props} />;

export default YjsEditor;
