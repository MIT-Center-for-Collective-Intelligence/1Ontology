import React, { useState } from "react";
import { Box, Button, Stack, TextField, Typography } from "@mui/material";
import { T, reviewStyles } from "./reviewStyles";

type Props = {
  /** What accepting this proposal will add. */
  hint: string;
  onAccept: (decision: { reason: string }) => void;
  onCancel: () => void;
  dark: boolean;
};

/** Why a proposal is accepted. The note is kept with the decision and shown
 * on hover beside "Accepted", like a rejection's reason. */
const AcceptPanel = ({ hint, onAccept, onCancel, dark }: Props) => {
  const { line, faceSx, gh, filledSx } = reviewStyles(dark);
  const [note, setNote] = useState("");
  const reason = note.trim();
  return (
    <Box
      sx={{
        border: `1px solid ${line}`,
        borderRadius: "8px",
        p: "16px",
      }}
    >
      <TextField
        size="small"
        fullWidth
        multiline
        minRows={2}
        autoFocus
        placeholder="Why are you accepting this proposal? (optional)"
        value={note}
        onChange={(e) => setNote(e.target.value)}
        sx={{ mb: 1 }}
      />
      <Typography sx={{ ...T.small, color: "text.secondary", mb: 1.5 }}>
        {hint}
      </Typography>
      <Stack direction="row" gap={1}>
        <Button
          size="small"
          disableElevation
          sx={filledSx(gh.green, gh.greenHover)}
          onClick={() => onAccept({ reason })}
        >
          Accept
        </Button>
        <Button size="small" sx={faceSx()} onClick={onCancel}>
          Cancel
        </Button>
      </Stack>
    </Box>
  );
};

export default AcceptPanel;
