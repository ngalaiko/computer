{ pkgs }:
pkgs.replaceVars ./quota.ts {
  node = "${pkgs.nodejs-slim}/bin/node";
  piquota = "${pkgs.piquota}/bin/piquota.js";
}
