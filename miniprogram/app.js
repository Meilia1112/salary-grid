App({
  onLaunch() {
    const { getState } = require("./utils/store");
    getState();
  }
});
