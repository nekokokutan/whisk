// File access for folders that belong to other programs. Electron's fs opens every .asar as if it were a folder and keeps it locked.
module.exports = process.versions.electron ? require('original-fs') : require('fs');
