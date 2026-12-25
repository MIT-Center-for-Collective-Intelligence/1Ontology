import { ONTOLOGY_APPS } from "@components/lib/CONSTANTS";

export const DEFAULT_APP_PATH = `/${ONTOLOGY_APPS[0].id.replaceAll(" ", "_")}`;

// Define routes for navigation in the application
const ROUTES = {
  home: "/", // Home page
  signIn: "/signin", // Sign In page
  signUp: "/signup", // Sign Up page
  Ontology: "/Ontology", // Ontology page Contains the full project
  forgotPassword: "/forgot-password", // Forgot Password page
};

// Export the routes for use in other parts of the application
export default ROUTES;
