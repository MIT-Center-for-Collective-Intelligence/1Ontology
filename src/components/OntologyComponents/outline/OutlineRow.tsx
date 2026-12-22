import clsx from "clsx";
import { createContext, useContext, useRef, useState } from "react";
import type { NodeApi, NodeRendererProps } from "react-arborist";
import KeyboardArrowRightIcon from "@mui/icons-material/KeyboardArrowRight";
import ChatIcon from "@mui/icons-material/Chat";
import { Tooltip } from "@mui/material";
import CopyTitleButton from "../CopyTitleButton";
import styles from "../drag.tree.module.css";
import { ENTER_WINDOW_MS, INDENT_STEP } from "./constants";
import { isProposalRow } from "./rows";
import type { OutlineRowData, RowState } from "./types";

const COPY_BUTTON_CLASS = "outline-copy-button";

export const RowContext = createContext<RowState | null>(null);

const IndentLines = ({ indent }: { indent: number }) => (
  <div className={styles.indentLines}>
    {Array.from(
      { length: Math.max(0, Math.round(indent / INDENT_STEP)) },
      (_, index) => (
        <div key={index} />
      ),
    )}
  </div>
);

/**
 * One row of the outline. It is defined at module level, so its identity
 * never changes: react-arborist renders it as a component, and a new
 * function on each render would unmount and remount every row. What changes
 * (the open node, loading rows, counts) comes through RowContext.
 */
export function OutlineRow({
  node,
  style,
  dragHandle,
}: NodeRendererProps<OutlineRowData>) {
  const ctx = useContext(RowContext);
  const inputRef = useRef<HTMLInputElement>(null);
  // Decided once, when the row appears: a row that comes in with an
  // expansion fades in, and re-rendering it later never replays that.
  const [enteredAt] = useState<number | null>(() =>
    ctx?.actions.isEntering(node.parent?.id) ? performance.now() : null,
  );
  if (!ctx) return null;

  const { data } = node;
  const indent = Number.parseFloat(`${style.paddingLeft || 0}`);
  const isLoading = ctx.loadingIds.has(data.id);
  const entering =
    enteredAt !== null && performance.now() - enteredAt < ENTER_WINDOW_MS * 2;
  // Siblings come in one after another, a few milliseconds apart.
  const rowStyle = entering
    ? { ...style, animationDelay: `${Math.min(node.childIndex, 8) * 18}ms` }
    : style;

  if (data.isLoadingPlaceholder) {
    const width = data.id.endsWith("-1")
      ? "74%"
      : data.id.endsWith("-2")
        ? "58%"
        : "66%";
    return (
      <div
        style={rowStyle}
        id={data.id}
        className={clsx(styles.node, styles.skeletonRow, {
          [styles.rowEnter]: entering,
        })}
      >
        <IndentLines indent={indent} />
        <span className={styles.skeletonTrack}>
          <span className={styles.skeletonBar} style={{ width }} />
        </span>
      </div>
    );
  }

  // A skill's row has its proposal's id, so it highlights when that
  // temporary node is the one open.
  const highlightable = !data.category || !!data.highlightWhenActive;
  const isActiveNode = data.nodeId === ctx.activeNodeId && highlightable;
  const isPulsing =
    !!ctx.pulse &&
    data.nodeId === ctx.pulse.nodeId &&
    !isProposalRow(data) &&
    highlightable;
  const count = ctx.specializationNumsUnder[data.id];
  const onetCount = ctx.specializationNumsUnder[`${data.id}-extra`];
  const alternatives = data.actionAlternatives || [];

  return (
    <div
      // A new pulse restarts its animation.
      key={isPulsing ? `pulse-${ctx.pulse!.key}` : "row"}
      ref={dragHandle}
      style={rowStyle}
      id={data.id}
      className={clsx(styles.node, styles.treeNode, node.state, {
        [styles.activeNode]: isActiveNode,
        [styles.withCopyButton]: ctx.showCopyButton,
        [styles.pulse]: isPulsing,
        [styles.rowEnter]: entering,
      })}
      onPointerEnter={
        node.isInternal ? () => ctx.actions.hoverStart(node) : undefined
      }
      onPointerLeave={node.isInternal ? ctx.actions.hoverEnd : undefined}
    >
      <IndentLines indent={indent} />
      <div
        className={clsx(styles.arrowHitbox, {
          [styles.clickableArrow]: node.isInternal,
        })}
        onClick={(e) => {
          if (node.isInternal) {
            e.stopPropagation();
            ctx.actions.toggle(node);
          }
        }}
      >
        <FolderArrow node={node} isLoading={isLoading} />
      </div>
      <div className={styles.labelContainer}>
        <span
          className={clsx(styles.text, {
            [styles.categoryText]: data.category,
          })}
        >
          {node.isEditing ? (
            <Input node={node} inputRef={inputRef} />
          ) : (
            <span
              className={clsx(styles.nodeLabel, {
                [styles.mutedLabel]: data.task || data.comments,
                [styles.skillLabel]:
                  data.skillRow || !!data.name?.startsWith("(AI skill)"),
                [styles.categoryLabel]: data.category,
                [styles.onetLabel]: !data.category && !!data.oNetTask,
              })}
            >
              <RowTitle full={data.name}>
                {data.category ? <CollectionName name={data.name} /> : data.name}
              </RowTitle>
              {!data.category &&
                !isProposalRow(data) &&
                ctx.nodesWithComments.has(data.nodeId) && (
                  <Tooltip title="You have unread comments" arrow>
                    <ChatIcon className={styles.commentIcon} />
                  </Tooltip>
                )}
              {count > 0 && (
                <Tooltip
                  title={`Total number of ${data.name.toLowerCase() === "act" ? "activities" : "entities"} under this sub-ontology`}
                  arrow
                >
                  <span className={styles.countBadge}>{count}</span>
                </Tooltip>
              )}
              {onetCount > 0 && (
                <Tooltip
                  title="Total number of O*Net tasks under this sub-ontology"
                  arrow
                >
                  <span className={styles.countBadge}>{onetCount}</span>
                </Tooltip>
              )}
              {alternatives.length > 0 && (
                <>
                  <span className={styles.alternativesLabel}>
                    Alternatives:
                  </span>
                  <span className={styles.alternativesText}>
                    {alternatives.join(", ")}
                  </span>
                </>
              )}
              {ctx.showCopyButton && !isProposalRow(data) && (
                <CopyTitleButton
                  text={data.name}
                  className={COPY_BUTTON_CLASS}
                  sx={{ ml: 0.75, verticalAlign: "middle" }}
                />
              )}
            </span>
          )}
        </span>
      </div>
    </div>
  );
}

/** A row's title. One too long for the row ends in "…", and then the whole
 * title shows when the pointer rests on it. */
function RowTitle({
  full,
  children,
}: {
  full: string;
  children: React.ReactNode;
}) {
  const [cut, setCut] = useState(false);
  return (
    <Tooltip
      // An empty title shows no tooltip.
      title={cut ? full : ""}
      placement="bottom-start"
      enterDelay={500}
      enterNextDelay={250}
      disableInteractive
    >
      <span
        className={styles.nodeTitle}
        onMouseEnter={(e) => {
          const el = e.currentTarget;
          setCut(el.scrollWidth > el.clientWidth);
        }}
      >
        {children}
      </span>
    </Tooltip>
  );
}

/** A collection's name, with its brackets fainter than the name. */
function CollectionName({ name }: { name: string }) {
  const inner = /^\[(.*)\]$/.exec(name)?.[1];
  if (inner === undefined) return <>{name}</>;
  return (
    <>
      <span className={styles.bracket}>[</span>
      {inner}
      <span className={styles.bracket}>]</span>
    </>
  );
}

function Input({
  node,
  inputRef,
}: {
  node: NodeApi<OutlineRowData>;
  inputRef: React.RefObject<HTMLInputElement>;
}) {
  return (
    <input
      ref={inputRef}
      autoFocus
      name="name"
      type="text"
      defaultValue={node.data.name}
      onFocus={(e) => e.currentTarget.select()}
      onBlur={() => node.reset()}
      onKeyDown={(e) => {
        if (e.key === "Escape") node.reset();
        if (e.key === "Enter") node.submit(e.currentTarget.value);
      }}
      style={{
        width: "100%",
      }}
    />
  );
}

/** The row's chevron. It turns, rather than being swapped, as the row opens:
 * at once on the click, before the children have loaded. A row with nothing
 * under it has a dot instead. */
function FolderArrow({
  node,
  isLoading = false,
}: {
  node: NodeApi<OutlineRowData>;
  isLoading?: boolean;
}) {
  const hasChildren = node.isInternal && (node.children || []).length > 0;
  const expandable =
    node.isInternal && (hasChildren || !!node.data.hasUnresolvedChildren);
  // A node with nothing under it has a dot where the chevron would be.
  const leaf = !expandable && !isLoading && !node.data.category;

  return (
    <span className={styles.arrow}>
      {expandable ? (
        <KeyboardArrowRightIcon
          fontSize="inherit"
          className={clsx(styles.chevron, {
            [styles.chevronOpen]: node.isOpen && (hasChildren || isLoading),
          })}
        />
      ) : leaf ? (
        <span className={styles.leafDot} />
      ) : null}
    </span>
  );
}
