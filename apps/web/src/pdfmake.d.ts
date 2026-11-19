// @types/pdfmake solo tipa el paquete raíz; la web usa el build de navegador por ruta explícita
// (así vitest/jsdom y Vite cargan el mismo archivo, no el de Node). `default` es la instancia de pdfmake.
declare module 'pdfmake/build/pdfmake' {
  import * as pdfMake from 'pdfmake'
  export default pdfMake
}
