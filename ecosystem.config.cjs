module.exports = {
  apps: [
    {
      name: 'email-agent',
      script: 'dist/index.js',
      autorestart: true,
      watch: false,
    },
  ],
};