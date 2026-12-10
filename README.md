# tdt-server

Servidor (backend) de la aplicación **tdt-world**, una app para ver canales de televisión de la TDT por países. Está hecho con **Node.js** y se encarga de validar los streams y de actuar como proxy para los que exigen cabeceras especiales, de modo que el cliente Angular pueda reproducirlos sin problemas de CORS ni de cabeceras.

> **Estado del documento:** este README se ha redactado a partir de la información disponible del proyecto. Los apartados marcados como **Pendiente de completar** dependen del código de `index.js` y de `package.json`, y deben revisarse antes de darlo por definitivo.

---

## Tabla de contenidos

- [Descripción](#descripción)
- [Arquitectura](#arquitectura)
- [Características](#características)
- [Estructura del repositorio](#estructura-del-repositorio)
- [Requisitos](#requisitos)
- [Instalación](#instalación)
- [Ejecución en local](#ejecución-en-local)
- [Variables de entorno](#variables-de-entorno)
- [API](#api)
- [CORS](#cors)
- [Despliegue](#despliegue)
- [Solución de problemas](#solución-de-problemas)
- [Aviso legal sobre los streams](#aviso-legal-sobre-los-streams)
- [Proyecto relacionado](#proyecto-relacionado)
- [Autoría y licencia](#autoría-y-licencia)

---

## Descripción

`tdt-server` es la parte servidor de **tdt-world**, que se compone de dos piezas:

| Pieza | Tecnología | Función |
|-------|------------|---------|
| **client** | Angular | Selector de países con bandera, lista de canales con filtro por categoría y buscador, y reproductor al seleccionar un canal. |
| **server** (este repositorio) | Node.js | Valida que los streams respondan y hace de proxy para los que necesitan cabeceras concretas. |

La app muestra un aviso de «stream no disponible» cuando un canal falla y permite probar otro stream del mismo canal. Para que eso funcione de forma fiable, el cliente se apoya en este servidor.

## Arquitectura

```text
┌──────────────────┐        ┌──────────────────┐        ┌────────────────────────┐
│  Cliente Angular │ ─────▶ │    tdt-server    │ ─────▶ │ Servidores de streams  │
│  (tdt-world)     │ ◀───── │  (Node.js)       │ ◀───── │ (HLS u otros, terceros)│
└──────────────────┘        └──────────────────┘        └────────────────────────┘
        navegador             validación + proxy           origen del vídeo
```

1. El cliente pide al servidor que compruebe un stream o que lo sirva a través de él.
2. El servidor consulta el origen, añadiendo las cabeceras que haga falta.
3. El resultado vuelve al cliente, que decide si reproduce el stream o ofrece una alternativa.

> **Pendiente de completar:** indicar de dónde salen los datos de canales (el proyecto se planteó con la lista gratuita de iptv-org) y si el servidor los sirve o solo valida y hace de proxy.

## Características

- Validación de streams: comprueba si un stream está disponible antes (o en lugar) de intentar reproducirlo.
- Proxy para streams que exigen cabeceras especiales, evitando los bloqueos del navegador.
- Pensado para convivir con un frontend alojado en otro dominio (ver [CORS](#cors)).
- Código en un único archivo de entrada (`index.js`), sencillo de leer y de desplegar.

## Estructura del repositorio

```text
tdt-server/
├── index.js            # Punto de entrada del servidor
├── package.json        # Dependencias y scripts
├── package-lock.json   # Versiones exactas de las dependencias
└── README.md           # Este archivo
```

> **Nota:** el repositorio tiene actualmente la carpeta `node_modules/` subida a Git. No debería estar versionada: se recomienda añadir un `.gitignore` (ver [Buenas prácticas](#buenas-prácticas-del-repositorio)).

## Requisitos

- **Node.js** en una versión LTS reciente (se recomienda fijarla; ver [Despliegue](#despliegue)).
- **npm** (incluido con Node.js).
- Acceso a Internet desde el servidor, para llegar a los streams de terceros.

> **Pendiente de completar:** versión mínima de Node que declara `package.json` en el campo `engines`, si existe.

## Instalación

```bash
# 1. Clonar el repositorio
git clone https://github.com/jsersan/tdt-server.git
cd tdt-server

# 2. Instalar las dependencias
npm install
```

## Ejecución en local

```bash
node index.js
```

Si `package.json` define un script de arranque, también puede usarse:

```bash
npm start
```

Por defecto, los servidores Node de este tipo escuchan en el puerto indicado por la variable `PORT` o, si no existe, en un puerto fijo del propio código.

> **Pendiente de completar:** puerto por defecto en local y mensaje que imprime el servidor al arrancar.

## Variables de entorno

> **Pendiente de completar:** lista de variables que lee `index.js` (por ejemplo `PORT`). Si el servidor no usa ninguna, indicarlo aquí.

| Variable | Obligatoria | Descripción | Ejemplo |
|----------|-------------|-------------|---------|
| `PORT` | _por confirmar_ | Puerto en el que escucha el servidor. | `3000` |

Nunca subas archivos `.env` ni claves al repositorio.

## API

> **Pendiente de completar:** rutas reales que expone `index.js`. La tabla siguiente es una plantilla para rellenar con los endpoints de validación y proxy, con sus parámetros y respuestas.

| Método | Ruta | Descripción | Parámetros | Respuesta |
|--------|------|-------------|------------|-----------|
| `GET` | _por completar_ | Comprueba si un stream está disponible. | _por completar_ | _por completar_ |
| `GET` | _por completar_ | Sirve un stream a través del servidor (proxy). | _por completar_ | _por completar_ |

Ejemplo de uso desde la terminal, una vez conocida la ruta:

```bash
curl -i "http://localhost:3000/<ruta>?url=<URL_DEL_STREAM>"
```

## CORS

El frontend de tdt-world se sirve desde un dominio distinto al del servidor, así que el navegador exige que este responda con las cabeceras CORS adecuadas, incluida la respuesta a la petición previa (`OPTIONS`, el _preflight_).

Recomendaciones:

- Permite solo los orígenes que necesites (el dominio del frontend y, en desarrollo, `http://localhost:4200`).
- Declara el middleware de CORS **antes** de las rutas.
- Si el navegador muestra un error de CORS, comprueba primero que el servidor está funcionando (ver [Solución de problemas](#solución-de-problemas)): una caída del servidor se ve en el navegador como un error de CORS.

## Despliegue

El repositorio está vinculado a dos direcciones:

| Plataforma | URL | Observaciones |
|------------|-----|---------------|
| Render | <https://tdt-server.onrender.com> | Servicio `tdt-server` desplegado desde este repositorio. |
| Vercel | <https://tdt-server.vercel.app> | Enlace que figura en la sección _About_ del repositorio. |

> **Pendiente de completar:** indicar cuál de las dos es la que está en uso y desactivar o eliminar la otra para evitar confusiones. El cliente Angular debe apuntar a la que quede activa.

### Render

- En el plan gratuito, el servicio suele «dormirse» tras un periodo sin tráfico, por lo que la primera petición puede tardar en responder.
- El puerto lo asigna la plataforma mediante `PORT`, así que el servidor debe usar `process.env.PORT`.

### Vercel

Vercel no ejecuta un servidor que escuche en un puerto, sino que invoca la aplicación en cada petición. Para un servidor Express esto implica:

- Que `index.js` **exporte** la aplicación (`module.exports = app;`) y que solo llame a `app.listen(...)` cuando se ejecute en local:

  ```js
  if (require.main === module) {
    app.listen(PORT, () => console.log(`Servidor en el puerto ${PORT}`));
  }

  module.exports = app;
  ```

- Que la versión de Node esté fijada. Vercel puede usar una versión de Node más reciente que la de tu equipo, y algunas dependencias antiguas fallan al cargarse con versiones muy nuevas. Se fija en `package.json`:

  ```json
  {
    "engines": {
      "node": "22.x"
    }
  }
  ```

- Que las variables de entorno estén definidas en el panel del proyecto, y redesplegar después de cambiarlas.

> **Pendiente de completar:** confirmar si `index.js` ya exporta la aplicación y si existe un `vercel.json`.

## Solución de problemas

| Síntoma | Causa probable | Qué hacer |
|---------|----------------|-----------|
| El navegador muestra un error de CORS | El servidor está caído (la plataforma responde con su propia página de error, sin cabeceras CORS) o el origen no está permitido | Prueba una ruta sencilla con `curl -i` y mira el código HTTP. Si es 500, revisa los registros de la plataforma. Si responde bien, revisa la lista de orígenes permitidos. |
| `FUNCTION_INVOCATION_FAILED` en Vercel | El módulo falla al cargarse | Mira los _Runtime Logs_, comprueba la versión de Node y que `index.js` exporte la aplicación. |
| La primera petición en Render tarda mucho | El servicio estaba dormido | Espera unos segundos y repite. |
| Un stream no se reproduce | El origen no está disponible o exige cabeceras | Comprueba el stream con el endpoint de validación y prueba a servirlo por el proxy. |

## Aviso legal sobre los streams

Este proyecto no aloja ni emite contenido audiovisual: solo valida y reenvía streams que publican terceros. Cada canal pertenece a su titular. Es responsabilidad de quien despliegue o use el servidor asegurarse de que el acceso a cada stream es legítimo en su país y de respetar las condiciones de uso de sus orígenes.

## Buenas prácticas del repositorio

Para dejar el repositorio limpio, conviene dejar de versionar `node_modules/` y añadir un `.gitignore`:

```bash
printf "node_modules/\n.env\n.DS_Store\n" > .gitignore
git rm -r --cached node_modules
git add .gitignore
git commit -m "Dejar de versionar node_modules y añadir .gitignore"
git push
```

Las dependencias se reinstalan siempre con `npm install` (o `npm ci`, que respeta `package-lock.json`).

## Proyecto relacionado

- **Cliente Angular de tdt-world:** aplicación que consume este servidor.

> **Pendiente de completar:** enlace al repositorio del cliente y a la URL pública de la aplicación.

## Autoría y licencia

- Autor: [jsersan](https://github.com/jsersan)
- Licencia: **sin definir**. Añade un archivo `LICENSE` si quieres permitir expresamente el uso y la redistribución del código.
