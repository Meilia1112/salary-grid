App({
  onLaunch() {
    const { ensureState } = require("./utils/store");
    ensureState();
  }
});
