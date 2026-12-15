{ config, ... }:
{
  home.sessionVariables.LEDGER_FILE = "${config.home.homeDirectory}/finance/main.ledger";
}
