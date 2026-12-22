import {
  Button,
  styled,
  Tooltip,
  tooltipClasses,
  TooltipProps,
  Typography,
} from "@mui/material";
import { Box } from "@mui/system";
import React from "react";
import { IChatMessage, Reaction } from "@components/types/IChat";
import { DESIGN_SYSTEM_COLORS } from "@components/lib/theme/colors";
import { shortenNumber } from "@components/lib/utils/utils";
import { getJoinUsernames } from "@components/lib/utils/string.utils";

type EmoticonsProps = {
  message: IChatMessage;
  reactionsMap: { [emoji: string]: Reaction[] };
  toggleEmojiPicker: (event: any, boxRef: any, message?: IChatMessage) => void;
  toggleReaction: (comment: IChatMessage, emoji: string) => void;
  user: any;
  boxRef: any;
};

export const Emoticons = ({
  message,
  reactionsMap,
  toggleEmojiPicker,
  toggleReaction,
  user,
  boxRef,
}: EmoticonsProps) => {
  if (Array.isArray(reactionsMap)) {
    return;
  }

  const HtmlTooltip = styled(({ className, ...props }: TooltipProps) => (
    <Tooltip {...props} classes={{ popper: className }} />
  ))(({ theme }) => ({
    [`& .${tooltipClasses.tooltip}`]: {
      backgroundColor: theme.palette.mode === "dark" ? "black" : "#f5f5f9",
      color: "rgba(124, 118, 118, 0.87)",
      maxWidth: 220,
      fontSize: theme.typography.pxToRem(12),
      border:
        theme.palette.mode === "dark"
          ? "1px solid #dadde9"
          : "1px solid rgb(18, 18, 20)",
    },
  }));
  return (
    <Box
      sx={{
        display: "flex",
        flexWrap: "wrap",
        alignItems: "center",
        gap: "4px",
      }}
    >
      {Object.entries(reactionsMap).map(
        ([emoji, reactors]: [string, Reaction[]]) => {
          const reactedByCurrentUser =
            reactors.findIndex((c) => c.user === user.uname) !== -1;
          return (
            <HtmlTooltip
              placement="top"
              key={emoji}
              title={
                <Box
                  sx={{
                    textAlign: "center",
                    border: "1psx solid gray",
                    borderRadius: "13px",
                  }}
                >
                  <Typography variant="body2">
                    {getJoinUsernames(reactors, user.uname)}
                    <span style={{ color: "gray" }}>reacted with {emoji}</span>
                  </Typography>
                </Box>
              }
              sx={{
                p: 0,
                borderRadius: "13px",
                "& .MuiTooltip-tooltip": {
                  color: "white",
                  padding: "5px !important",
                  borderRadius: "13px",
                },
              }}
            >
              <Button
                sx={{
                  color: (theme) =>
                    theme.palette.mode === "dark"
                      ? "rgba(255,255,255,0.9)"
                      : "#334966",
                  fontSize: "12.5px",
                  lineHeight: 1.6,
                  fontWeight: 600,
                  minWidth: "0",
                  padding: "1px 8px",
                  borderRadius: "999px",
                  border: reactedByCurrentUser
                    ? "1px solid rgba(255, 153, 84, 0.75)"
                    : "1px solid transparent",
                  background: (theme) =>
                    theme.palette.mode === "dark"
                      ? reactedByCurrentUser
                        ? "rgba(255, 145, 66, 0.2)"
                        : "rgba(255,255,255,0.08)"
                      : reactedByCurrentUser
                        ? "rgba(255, 170, 106, 0.2)"
                        : "rgba(18, 30, 60, 0.06)",
                  "&:hover": {
                    background: (theme) =>
                      theme.palette.mode === "dark"
                        ? "rgba(255,255,255,0.14)"
                        : "rgba(18, 30, 60, 0.1)",
                  },
                }}
                onClick={() => toggleReaction(message, emoji)}
              >
                {emoji}{" "}
                <span
                  style={{
                    fontWeight: reactedByCurrentUser ? "bold" : "",
                    paddingLeft: "2px",
                  }}
                >
                  {shortenNumber(reactors.length, 2, false)}
                </span>
              </Button>
            </HtmlTooltip>
          );
        },
      )}
      {/* {Object.keys(reactions)?.length > 0 && (
        <IconButton onClick={handleAddReaction}>
          <AddReactionIcon color="secondary" />
        </IconButton>
      )} */}
    </Box>
  );
};
