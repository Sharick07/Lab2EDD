# 🕵️ CYBERDETECTIVE: Red en Crisis — Manual del Jugador

---

## ¿Qué es este juego?

Eres un **detective digital** en NetCity, una red social donde un ataque coordinado de bots está propagando contenido tóxico. Tu trabajo es **contener la propagación** antes de que destruya la red.

Piensa en los nodos como **personas o servidores** conectados entre sí. El veneno se contagia de nodo en nodo, como una infección.

---

## La pantalla de juego

```
┌─────────────────────────────────────────────────────┐
│  MISIÓN  │  ██████░░ TOXICIDAD 45%  │ 14:32 │ ANÁLISIS │
├─────────────────────────────────────────────────────┤
│                                                     │
│          [nodos conectados entre sí]         OBJETI-│
│                                              VOS ▶  │
│                                                     │
├─────────────────────────────────────────────────────┤
│ CASO │ 14:32 ⚠️ @valeria_m ha sido comprometido     │
└─────────────────────────────────────────────────────┘
```

- **Arriba:** barra de toxicidad global + temporizador
- **Canvas central:** el mapa de la red con todos los nodos
- **Arriba derecha:** tus objetivos del caso
- **Abajo:** registro de lo que va pasando

---

## Colores de los nodos

| Color | Estado | Qué hacer |
|---|---|---|
| 🔵 Azul | Activo y sano | Puedes ignorarlo o investigarlo |
| 🟡 Amarillo | Bajo presión | Protegerlo antes de que empeore |
| 🟠 Naranja | En peligro | Actuar urgente |
| 🔴 Rojo | Comprometido | Prioridad máxima |
| 🟢 Verde | Recuperado | Está bien |
| 🟣 Morado | Bot malicioso | Neutralizarlo |

---

## Cómo actuar — el flujo básico

**1. Haz clic en cualquier nodo** → aparece una tarjeta flotante con opciones

**2. Elige una acción según la situación:**

| Botón | Cuándo usarlo |
|---|---|
| 🔍 **Investigar conexiones** | Para ver a todos los vecinos de un nodo y descubrir quién está infectado |
| 🧵 **Seguir el rastro** | Para rastrear el camino completo desde un nodo hasta el origen del ataque |
| 🛡 **Proteger** | En nodos sanos o en peligro — los hace inmunes a la infección |
| 🗺 **Trazar ruta segura…** | Para encontrar el camino menos peligroso entre dos nodos (clic aquí → clic en destino) |
| 🚫 **Bloquear propagación…** | Para cortar el flujo tóxico entre dos puntos (clic aquí → clic en destino) |
| 🔧 **Reparar conexiones** | Cuando hay conexiones rotas entre nodos |
| ⚡ **Neutralizar amenaza** | Solo en bots — los elimina permanentemente |

**3. Clic derecho** en un nodo → acción rápida instantánea (proteger o neutralizar sin abrir la tarjeta)

---

## Estrategia básica para no perder

```
Al inicio:
  1. Haz clic en el Hub principal (el nodo más grande/amarillo)
     → "Investigar conexiones" para ver el mapa completo

  2. Busca los nodos rojos/naranjas
     → Protégelos o investiga de dónde viene la infección

  3. Si ves un BOT (morado)
     → Neutralízalo inmediatamente con clic derecho

  4. Usa "📡 ANÁLISIS" (botón del HUD) una vez
     → Analiza toda la red de golpe y te da una visión global
```

---

## Objetivo

> La barra de **TOXICIDAD** arriba sube con el tiempo. Si llega al **100% → pierdes**.

Para ganar debes:
- ✅ Completar los **objetivos** del panel superior derecho
- ✅ Salvar el mayor número de nodos posible
- ✅ Neutralizar los bots antes de que se expandan
- ✅ Aguantar hasta que se acabe el tiempo con la red mayormente sana

---

## Objetivo

> La barra de **TOXICIDAD** arriba sube con el tiempo. Si llega al **100% → pierdes**.

Para ganar debes:
- ✅ Completar los **objetivos** del panel superior derecho
- ✅ Salvar el mayor número de nodos posible
- ✅ Neutralizar los bots antes de que se expandan
- ✅ Aguantar hasta que se acabe el tiempo con la red mayormente sana

---

## Consejos rápidos

- **Empieza siempre por el Hub** (el nodo central más grande) — si cae, la red colapsa
- **Los bots se multiplican** con el tiempo — neutralízalos rápido
- Para acciones de **dos nodos** (ruta segura, bloquear): primero clic en el nodo origen, luego en el destino
- **ESC** cancela cualquier acción pendiente
- La toxicidad sube sola — nunca te quedes sin hacer nada

---

## Misiones disponibles

| Misión | Nombre | Dificultad | Objetivo principal |
|---|---|---|---|
| DEMO | Feria Universitaria | ⭐ Tutorial | Aprender los controles |
| 1 | Rastros del Acoso | ⭐⭐ | Mapear propagación e identificar bots |
| 2 | Ruta Segura | ⭐⭐⭐ | Trazar caminos seguros bajo presión |
| 3 | Reconstruir la Red | ⭐⭐⭐ | Reparar conexiones destruidas |
| 4 | Control del Impacto | ⭐⭐⭐⭐ | Contener propagación masiva |
| 5 | El Núcleo (Final) | ⭐⭐⭐⭐⭐ | Confrontar al origen del ataque |

> **Recomendación:** empieza con la **DEMO RÁPIDA** desde el menú principal.

---

*CyberDetective: Red en Crisis — Laboratorio 2 EDD*
