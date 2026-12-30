App({
  onLaunch() {
    // Leave empty to select the default environment bound to the real AppID.
    const env = ''
    if (wx.cloud) wx.cloud.init(env ? { env } : {})
  }
})
