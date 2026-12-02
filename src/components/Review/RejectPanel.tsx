import React, { useState } from "react";
import {
  Box,
  Button,
  Checkbox,
  FormControlLabel,
  Stack,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from "@mui/material";
import { T, reviewStyles, shortText } from "./reviewStyles";

/** Why a proposal is rejected, and whether its activity is out of place. */
const REASONS = ["Wrong step", "Missing step", "Not enough evidence", "Other"];

type Props = {
  /** The generalization it may not belong under; none hides the question. */
  under: string | null;
  /** What ticking "does not belong" leads to. */
  hint: string;
  onReject: (decision: { reason: string; doesNotBelong: boolean }) => void;
  dark: boolean;
};

const RejectPanel = ({ under, hint, onReject, dark }: Props) => {
  const { line, colors, gh, filledSx } = reviewStyles(dark);
  const [reasons, setReasons] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [notHere, setNotHere] = useState(false);
  const reason = [...reasons, note.trim()].filter(Boolean).join(" — ");
  return (
    <Box
      sx={{
        border: `1px solid ${line}`,
        borderRadius: "8px",
        p: "16px",
      }}
    >
      <ToggleButtonGroup
        size="small"
        value={reasons}
        onChange={(_, v: string[]) => setReasons(v)}
        sx={{
          flexWrap: "wrap",
          gap: 1,
          "& .MuiToggleButtonGroup-grouped": {
            border: "1px solid",
            borderColor: `${line} !important`,
            borderRadius: "6px !important",
            px: 1.5,
            py: 0.4,
            fontSize: 13,
            lineHeight: 1.5,
            textTransform: "none",
          },
          "& .Mui-selected": {
            borderColor: `${colors.bad} !important`,
            color: `${colors.bad} !important`,
          },
        }}
      >
        {REASONS.map((r) => (
          <ToggleButton key={r} value={r}>
            {r}
          </ToggleButton>
        ))}
      </ToggleButtonGroup>
      <TextField
        size="small"
        fullWidth
        multiline
        minRows={2}
        placeholder="Note (optional)"
        value={note}
        onChange={(e) => setNote(e.target.value)}
        sx={{ mt: 1.5 }}
      />
      {under && (
        <FormControlLabel
          sx={{ mt: 1, "& .MuiFormControlLabel-label": { fontSize: 13 } }}
          control={
            <Checkbox
              size="small"
              color="warning"
              checked={notHere}
              onChange={(e) => setNotHere(e.target.checked)}
            />
          }
          label={
            <span title={under}>
              It does not belong under {shortText(under, 40)}
            </span>
          }
        />
      )}
      {under && (
        <Typography sx={{ ...T.small, color: "text.secondary", ml: 3.5 }}>
          {hint}
        </Typography>
      )}
      <Stack direction="row" gap={1} sx={{ mt: 1.5 }}>
        <Button
          size="small"
          disableElevation
          disabled={!reason && !notHere}
          sx={{
            ...filledSx(gh.red, gh.redHover),
            "&.Mui-disabled": {
              color: "#fff",
              bgcolor: gh.red,
              opacity: 0.5,
            },
          }}
          onClick={() =>
            onReject({
              reason: reason || (notHere ? "Does not belong here" : ""),
              doesNotBelong: notHere,
            })
          }
        >
          Reject
        </Button>
      </Stack>
    </Box>
  );
};

export default RejectPanel;
