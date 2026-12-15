{ fetchFromGitHub, vimUtils }:
vimUtils.buildVimPlugin {
  pname = "rex-navigator.nvim";
  version = "0.1.1";
  src = fetchFromGitHub {
    owner = "baggiponte";
    repo = "rex-navigator.nvim";
    rev = "f119e181a27030efda5a167e46fb58de4201ccbe";
    hash = "sha256-P+4IDFWcKsQe/UGX/eZqBAjQaodAtI7gqwHwYA4Xu+E=";
  };
}
