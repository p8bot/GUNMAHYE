# Compilar APK de Android — Torque Bay

Este proyecto ya incluye el proyecto nativo de **Capacitor Android** en `/android` (orientación horizontal, tráfico LAN `ws://` permitido y soporte para configurar la IP del servidor dentro del juego).

## Opción 1 — Automática en la nube (sin instalar Android Studio)
1. Sube este proyecto a un repositorio de **GitHub**.
2. Ve a la pestaña **Actions** y abre el flujo **Build Torque Bay Android APK**.
3. Al finalizar, descarga el artefacto **`TorqueBay-debug-apk`** (`app-debug.apk`).
4. Instálalo en tu teléfono Android.

## Opción 2 — Local en tu PC (Android Studio / Gradle)
```bash
npm install
npm run cap:sync
cd android
./gradlew assembleDebug
```
En Windows usa `gradlew.bat assembleDebug`.  
El archivo generado aparecerá en:
`android/app/build/outputs/apk/debug/app-debug.apk`

(También puedes ejecutar `npx cap open android` para abrirlo directamente en Android Studio y compilar o firmar un APK/AAB de producción.)

## Cómo jugar en LAN desde el APK
1. En tu PC (misma red Wi-Fi), inicia el servidor del juego:
   ```bash
   npm run dev
   ```
2. Consulta la IP local de tu PC (por ejemplo `192.168.1.25`).
3. En el APK de tu teléfono, abre **Salas LAN**, escribe `192.168.1.25:3000` en **Servidor LAN / URL (para APK)** y pulsa **Conectar**.
