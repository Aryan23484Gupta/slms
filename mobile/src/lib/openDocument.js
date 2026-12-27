// The document the PDF screen shows. Kept in memory instead of the route, so a link from outside the
// app can never make the screen load something.
let current = null;
export const setOpenDocument = (doc) => {
  current = doc;
};
export const getOpenDocument = () => current;
