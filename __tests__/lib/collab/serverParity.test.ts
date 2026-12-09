/**
 * The collaborative editing server (yjsServer/) is its own package, built
 * and deployed apart from the app, so it keeps copies of a few things the
 * app defines. These must match, or the server would let someone into an
 * ontology the app keeps them out of, or the two would misread each other.
 */
import { RESTRICTED_ONTOLOGIES } from "@components/lib/review/access";
import { CLOSE, MESSAGE_APP } from "@components/lib/collab/protocol";

const server = {
  access: require("../../../yjsServer/lib/access"),
  protocol: require("../../../yjsServer/lib/protocol"),
};

test("the server restricts the same ontologies to the same accounts", () => {
  expect(server.access.RESTRICTED_ONTOLOGIES).toEqual(RESTRICTED_ONTOLOGIES);
});

test("the server and the app use the same message type and close codes", () => {
  expect(server.protocol.MESSAGE_APP).toBe(MESSAGE_APP);
  expect(server.protocol.CLOSE).toEqual(CLOSE);
});

test("the server applies the app's ontology rule", () => {
  for (const [appName, unames] of Object.entries(RESTRICTED_ONTOLOGIES)) {
    expect(server.access.canOpenOntology(appName, unames[0])).toBe(true);
    expect(server.access.canOpenOntology(appName, "someone-else")).toBe(false);
  }
  expect(
    server.access.canOpenOntology("any-other-ontology", "someone-else"),
  ).toBe(true);
});
