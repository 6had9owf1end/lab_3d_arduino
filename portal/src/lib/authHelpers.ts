const LOGIN_RE = /^[a-z0-9._-]{2,32}$/;

export function normalizeLogin(login: string): string {
  return login.trim().toLowerCase();
}

export function validateLogin(login: string): string | null {
  const norm = normalizeLogin(login);
  if (!norm) return 'Введите логин.';
  if (!LOGIN_RE.test(norm)) {
    return 'Логин: от 2 до 32 символов (латиница, цифры, «.», «_», «-»).';
  }
  return null;
}

/** Converts short student login (e.g. "obibkom") to a synthetic Firebase email. */
export function loginToSyntheticEmail(login: string): string {
  return `${normalizeLogin(login)}@arduinolab.local`;
}

/** Pads short passwords (e.g. "0000") so Firebase Auth accepts >= 6 characters. */
export function wrapPasswordForFirebase(password: string): string {
  return `lab_${password}`;
}

export function isSchoolCodeValid(inputCode: string, expectedCode: string): boolean {
  const cleanExpected = expectedCode.trim().toLowerCase();
  if (!cleanExpected) return false;
  return inputCode.trim().toLowerCase() === cleanExpected;
}

export function mapFirebaseAuthError(code: string | undefined): string {
  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Неверный логин или пароль.';
    case 'auth/email-already-in-use':
      return 'Этот логин уже занят. Попробуйте другой.';
    case 'auth/weak-password':
      return 'Пароль слишком короткий (минимум 2 символа).';
    case 'auth/too-many-requests':
      return 'Слишком много попыток входа. Подождите минуту и попробуйте снова.';
    case 'auth/network-request-failed':
      return 'Нет подключения к интернету или Firebase недоступен.';
    default:
      return 'Не удалось выполнить вход. Проверьте данные и настройки Firebase.';
  }
}
