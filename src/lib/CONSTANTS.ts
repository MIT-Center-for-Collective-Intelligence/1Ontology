import { DESIGN_SYSTEM_COLORS } from "./theme/colors";
export const development = process.env.NODE_ENV === "development";

export const ONET_COLOR = "#fb6c06";
export const ONET_TEXT_COLOR = "#ad3f00";
export const ONET_ACTIVE_FILL = "#fff1e0";

// Defining an object to hold initial values for various node types

export const DISPLAY: {
  [key: string]: string;
} = {
  numberOfIndividualsInGroup: "Number Of Individuals In Group",
  listOfIndividualsInGroup: "List Of Individuals In Group",
  capabilitiesRequired: "Capabilities Required",
  evaluationDimension: "Evaluation Dimensions",
  performancePredictionModels: "Performance Prediction Models",
  roleType: "Role Type",
  measurementUnits: "Measurement Units",
  typeOfProcess: "Type Of Process",
  typeOfActor: "Type Of Actor",
  directionOfDesirability: "Direction Of Desirability",
  criteriaForAcceptability: "Criteria For Acceptability",
  evaluationType: "Evaluation Type",
  rewardType: "Reward Type",
  preConditions: "Pre Conditions",
  postConditions: "Post Conditions",
  subActivities: "Sub Activities",
  rewardFunction: "Reward Function",
  parts: "Parts",
  isPartOf: "Is Part of",
  actor: "Actors",
  objectsActedOn: "Objects Acted On",
  ONetID: "O*Net ID",
  generalizations: 'Generalizations ("Parents")',
  specializations: 'Specializations ("Children")',
  most_efficiently_performed_by: "Most Efficiently Performed By",
  reason_for_most_efficiently_performed_by:
    "Reason for Most Efficiently Performed By",
};

export const NO_IMAGE_USER =
  "https://firebasestorage.googleapis.com/v0/b/ontology-41607.appspot.com/o/profilePicture%2Fno-img.png?alt=media&token=c784a749-6c29-4f7d-9495-f1dc8d948ae3";

export const SCROLL_BAR_STYLE = {
  "&::-webkit-scrollbar": {
    width: "12px",
  },
  "&::-webkit-scrollbar-track": {
    background: (theme: any) =>
      theme.palette.mode === "dark" ? "#28282a" : "white",
  },
  "&::-webkit-scrollbar-thumb": {
    backgroundColor: "#888",
    borderRadius: "10px",
    border: (theme: any) =>
      theme.palette.mode === "dark" ? "3px solid #28282a" : "3px solid white",
  },
  "&::-webkit-scrollbar-thumb:hover": {
    background: DESIGN_SYSTEM_COLORS.orange400,
  },
};

export const SpecialCharacterRegex = /^[a-zA-Z0-9\s]+$/;

export const PROPERTIES_ORDER: any = {
  activity: [
    "actor",
    "preConditions",
    "postConditions",
    "evaluationDimension",
    "References",
  ],
  actor: ["abilities", "typeOfActor", "parts", "isPartOf"],
  group: [
    "abilities",
    "individual",
    "numberOfIndividualsInGroup",
    "listOfIndividualsInGroup",
    "typeOfActor",
  ],
  incentive: [
    "reward",
    "evaluationDimension",
    "description",
    "rewardFunction",
    "capabilitiesRequired",
  ],
  evaluationDimension: [
    "evaluationType",
    "criteriaForAcceptability",
    "description",
    "directionOfDesirability",
    "measurementUnits",
  ],
  reward: ["rewardType", "units"],
  object: [],
  evaluation: [
    "criteriaForAcceptability",
    "measurementUnits",
    "directionOfDesirability",
  ],
};

// A node left with no generalization is moved under its type's root, into this collection
export const UNCLASSIFIED_COLLECTION = "unclassified";

export const UNCLASSIFIED: any = {
  activity: "Unclassified",
  object: "Unclassified Objects",
  actor: "Unclassified Actors",
  evaluationDimension: "Unclassified evaluation dimensions",
  incentive: "Unclassified incentives",
  reward: "Unclassified rewards",
};

export const WS_URL = development
  ? `ws://${process.env.NEXT_PUBLIC_DEV_WS_SERVER}/ws`
  : `wss://${process.env.NEXT_PUBLIC_WS_SERVER}/ws`;

export const CHAT_DISCUSSION_TABS = [
  {
    id: "discussion",
    title: "Discussion",
    placeholder: "Share your thoughts or start a discussion...",
  },
  {
    id: "bug_report",
    title: "Bug Reports",
    placeholder: "Describe the bug you encountered...",
  },
  {
    id: "feature_request",
    title: "Feature Requests",
    placeholder: "Suggest a new feature or improvement...",
  },
  { id: "help", title: "Help", placeholder: "Ask for help or guidance..." },
];

export const PROPERTIES_TO_IMPROVE: { [nodeType: string]: string[] } | any = {
  allTypes: [
    "title",
    "description",
    "specializations",
    "generalizations",
    "parts",
    "isPartOf",
  ],
  actor: ["abilities", "typeOfActor"],
  activity: [
    // "actor",
    // "objectsActedOn",
    // "evaluationDimension",
    // "PreConditions",
    // "postConditions",
  ],
  object: ["lifeSpan", "modifiability", "perceivableProperties"],
  evaluationDEmention: [
    "criteriaForAcceptability",
    "directionOfDesirability",
    "evaluationType",
    "measurementUnits",
  ],
  reward: [
    "units",
    "capabilitiesRequired",
    "rewardFunction",
    "evaluationDimension",
    "reward",
  ],
};

export const MODEL = "o3";
export const GEMINI_MODEL = "gemini-3.1-pro-preview";

/** The only ontology exposed through the secret /explore/ link. */
export const PUBLIC_ONTOLOGY_APP_ID = "final-hierarchy-with-o*net";

export const ONTOLOGY_APPS: any = development
  ? [
      {
        id: "test-ontology",
        name: "Test Ontology",
        group: "main",
      },
      {
        id: "final-hierarchy-with-o*net",
        name: "Final Hierarchy with O*Net",
        group: "main",
      },
      {
        id: "final-hierarchy-with-o*net-rob-title-review-2026-07-22",
        name: "Final Hierarchy with O*Net - Rob Title Review 2026-07-22",
        type: "other",
        editAccess: true,
        group: "main",
      },
      {
        id: "ontology-development-version",
        name: "Ontology - Development Version",
        type: "other",
        group: "sandbox",
      },
      {
        id: "final-hierarchy-with-o*net-parts",
        name: "Final Hierarchy with Parts",
        type: "other",
        group: "other",
      },
    ]
  : [
      {
        id: "final-hierarchy-with-o*net",
        name: "Final Hierarchy with O*Net",
        group: "main",
      },
      {
        id: "final-hierarchy-and-development",
        name: "Final Hierarchy and Development Version",
        group: "main",
      },
      {
        id: "ssg-skills-framework",
        name: "SSG Skills Framework",
        type: "other",
        editAccess: true,
        group: "other",
      },
      {
        id: "final-hierarchy-with-o*net-rob-title-review-2026-07-22",
        name: "Final Hierarchy with O*Net - Rob Title Review 2026-07-22",
        type: "other",
        editAccess: true,
        group: "main",
      },
      {
        id: "final-hierarchy-and-development-copy",
        name: "Final Hierarchy and Development Version (With AI Skills)",
        type: "other",
        editAccess: true,
        group: "main",
      },
      {
        id: "sandbox",
        name: "Sandbox (Final Hierarchy with O*Net)",
        type: "other",
        editAccess: true,
        group: "sandbox",
      },
      /*  {
        id: "sandbox-5",
        name: "AI-Peer Result",
        type: "other",
        adminAccess: true,
        group: "sandbox",
      }, */
      /* {
        id: "ontology-demo-version",
        name: "Ontology - Demo Version",
        type: "other",
        group: "other",
      }, */
      {
        id: "ontology-development-version",
        name: "Ontology - Development Version",
        type: "other",
        group: "other",
      },
      /*   {
        id: "final-hierarchy-with-o*net-parts",
        name: "Final Hierarchy with Parts",
        type: "other",
        group: "other",
      }, */
      {
        id: "noun-ontology",
        name: "Noun Ontology",
        type: "other",
        group: "other",
      },
      // {
      //   id: "onet-ontology",
      //   name: "O*NET Ontology Including Tasks",
      //   type: "other",
      //   group: "other",
      // },
      // {
      //   id: "onet-ontology-no-tasks",
      //   name: "O*NET Ontology Excluding Tasks",
      //   type: "other",
      //   group: "other",
      // },
    ];

export const SANDBOX_ONTOLOGY_APP_ID = "sandbox";

/** Max nodes visited when walking the specialization graph (cycle check, BFS). */
export const MAX_DERIVED_PATH_OP_VISITS = 100_000;

/** Max nodes collected in the affected specialization subtree for one derived-path run. */
export const MAX_DERIVED_PATH_BFS_NODES = 20_000;

/** Max Firestore writes in a single derived-path maintenance run. */
export const MAX_DERIVED_PATH_WRITES = 10_000;

export const performerColors: Record<string, string> = {
  "A single human": "#1976d2",
  "Collaboration of humans": "#9c27b0",
  "Collaboration of humans and AI": "#734946",
  AI: "#4caf50",
};

/** Marker shown next to a part that is optional. */
export const OPTIONAL_PART_SYMBOL = "O";
