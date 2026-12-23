// SSD at the limit its maker set for two minutes in a row: one notice, and again only after an hour.
// busy(): another card is open or a game or video fills the screen. Then it waits and tells as soon as that ends, if still hot.
module.exports = function hotWatch() {
  let from = 0, told = 0;
  return (t, now, busy = () => false) => {
    if (!t || t.c < t.limit) { from = 0; return false; }
    from ||= now; if (now - from < 120e3 || (told && now - told < 3600e3) || busy()) return false;
    told = now; return true;
  };
};
