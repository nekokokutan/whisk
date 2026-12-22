// Name, color, sentences and lists of the installer screens. The lists match what build/installer.nsh deletes.
const SETUP_APPS = {
  whisk: {
    name: 'Whisk', beta: true, close: true, startup: true,
    color: { acc: '#d9dee8', hi: '#eceff5', on: '#17191e', tint: '#e2e6ee', ring: 'rgba(217,222,232,.7)' },
    pt: { what: 'Libera memória do PC e limpa arquivos velhos.', data: ['Ajustes', 'Lista de programas para fechar'], files: ['Seus arquivos', 'Os outros apps'], also: 'Apagar também meus ajustes' },
    en: { what: 'Frees up memory and clears old files.', data: ['Settings', 'List of programs to close'], files: ['Your files', 'Your other apps'], also: 'Also delete my settings' },
  },
};
