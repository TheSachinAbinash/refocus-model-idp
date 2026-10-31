module.exports = ({ config }) => ({
  ...config,
  plugins: [
    [
      './plugins/withDemoNetwork.cjs',
      { allowCleartext: process.env.REFOCUS_ALLOW_CLEARTEXT === '1' },
    ],
  ],
});
