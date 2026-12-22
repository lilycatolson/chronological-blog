const { handler, ready } = require("../server");

module.exports = async (req, res) => {
  await ready();
  return handler(req, res);
};
