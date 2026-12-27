# ArduinoLab — Образовательный портал

Веб-портал (Vite + React + TypeScript + Firebase Auth / Firestore), который закрывает доступ авторизацией по короткому логину/паролю, хранит прогресс и схемы учеников в Firestore, даёт кабинет преподавателя и встраивает живой 3D-симулятор **ArduinoLab** (`https://6had9owf1end.github.io/lab_3d_arduino/`) через `<iframe>` и протокол `postMessage`.

## Быстрый старт

### 1. Создайте бесплатный проект Firebase
1. Откройте [Firebase Console](https://console.firebase.google.com/) и создайте новый проект (тариф **Spark — бесплатный**).
2. В разделе **Build → Authentication → Sign-in method** включите провайдер **Email/Password**.
   *(Портал сам преобразует логин вроде `obibkom` в `obibkom@arduinolab.local` и добавляет префикс `lab_` к коротким паролям вроде `0000`, чтобы проходить минимум 6 символов Firebase.)*
3. В разделе **Build → Firestore Database** создайте базу данных (в режиме **Production** или **Test**).
4. На вкладке **Rules** в Firestore добавьте стартовые правила безопасности:

```js
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    function isTeacher() {
      return request.auth != null &&
        exists(/databases/$(database)/documents/users/$(request.auth.uid)) &&
        get(/databases/$(database)/documents/users/$(request.auth.uid)).data.role == 'teacher';
    }

    match /users/{uid} {
      allow read: if request.auth != null && (request.auth.uid == uid || isTeacher());
      allow create: if request.auth != null && request.auth.uid == uid
        && request.resource.data.role == 'student';
      allow update: if isTeacher();
    }

    match /projects/{docId} {
      allow read: if request.auth != null && (
        resource.data.uid == request.auth.uid ||
        isTeacher()
      );
      allow create: if request.auth != null &&
        request.resource.data.uid == request.auth.uid;
      allow update: if request.auth != null && (
        (resource.data.uid == request.auth.uid && request.resource.data.uid == request.auth.uid) ||
        isTeacher()
      );
      allow delete: if request.auth != null && (
        resource.data.uid == request.auth.uid ||
        isTeacher()
      );
    }
  }
}
```

### 2. Заполните переменные окружения `.env`
1. В **Project Settings → General → Your apps** добавьте веб-приложение (`</>`) и скопируйте конфиг `firebaseConfig`.
2. В папке `portal/` скопируйте `.env.example` в `.env`:
   ```powershell
   Copy-Item .env.example .env
   ```
3. Вставьте ключи Firebase в `.env` и при необходимости поменяйте `VITE_SCHOOL_ACCESS_CODE` (код доступа для автоматической верификации учеников при регистрации).

### 3. Назначьте первого преподавателя (`role: 'teacher'`)
1. Запустите портал и зарегистрируйте свой аккаунт через форму «Регистрация» (например, логин `teacher`).
2. В **Firebase Console → Firestore Database → Data → `users/{ваш_uid}`** измените поля:
   - `role`: `'teacher'`
   - `verified`: `true`
3. Обновите страницу портала — в шапке появится вкладка **«👥 Ученики»** с подтверждением/блокировкой доступа и просмотром работ учеников в режиме `?embed=1&readonly=1`.

### 4. Запуск и сборка
```powershell
cd portal
npm.cmd install
npm.cmd run dev      # локальный сервер http://localhost:5174
npm.cmd run build    # проверка TypeScript и сборка в dist/
```

### 5. Деплой в Firebase Hosting
```powershell
cd portal
npx.cmd firebase-tools login
npm.cmd run deploy   # собирает dist/, публикует портал и правила firestore.rules
```
