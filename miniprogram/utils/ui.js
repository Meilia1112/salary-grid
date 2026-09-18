function setTabBarHidden(hidden) {
  const method = hidden ? "hideTabBar" : "showTabBar";
  if (typeof wx !== "undefined" && typeof wx[method] === "function") {
    wx[method]({ animation: true, fail() {} });
  }
}

module.exports = { setTabBarHidden };
