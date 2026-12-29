import { i18n } from './i18n';

/**
 * Spanish for the error messages the API sends, by their English text. The API
 * stays in English (its log, Home Assistant and scripts read it), so the
 * browser translates what it shows. `{…}` stands for a part that varies.
 *
 * `server-errors.spec.ts` reads the API's source and fails when it can send a
 * message that is missing here.
 */
const SPANISH: Record<string, string> = {
  // Anywhere
  'Internal server error': 'Error interno del servidor',
  'Too Many Requests': 'Demasiados intentos. Espera un poco y vuelve a probar.',
  'ThrottlerException: Too Many Requests': 'Demasiados intentos. Espera un poco y vuelve a probar.',
  'Bad Request': 'La petición no es válida',
  Forbidden: 'No tienes permiso para hacer esto',
  'Not Found': 'No encontrado',
  'File too large': 'El archivo es demasiado grande',
  'Payload Too Large': 'El archivo es demasiado grande',
  'Request Entity Too Large': 'El archivo es demasiado grande',
  'Bad Gateway': 'El servidor no responde',
  'Service Unavailable': 'El servidor no está disponible',
  'Gateway Timeout': 'El servidor tarda demasiado en responder',

  // Names for shops, companies and people
  'This went to one of your own accounts, so it has no name': 'Fue a una de tus propias cuentas, así que no lleva nombre',
  'This name no longer exists': 'Este nombre ya no existe',
  'There is another one with this name': 'Ya hay otro con este nombre',
  'Say by which words or account its payments are recognised': 'Indica con qué palabras o qué cuenta se reconocen sus pagos',
  'Another name already goes by these words or this account': 'Otro nombre ya se reconoce por estas palabras o esta cuenta',

  // The bank check
  'The difference with the bank has changed since it was shown': 'La diferencia con el banco ha cambiado desde que se mostró',

  // Investments
  'Investment not found': 'No se encontró la inversión',
  'That day has not come yet': 'Ese día aún no ha llegado',
  'One of these payments is already used elsewhere. Load the page again.': 'Uno de estos pagos ya se usa en otro sitio. Vuelve a cargar la página.',

  // Cash
  'Wallet not found': 'No se encontró la cartera',
  'Count not found': 'Ese recuento ya no está',
  'There is not that much left to explain. Load the page again.':
    'Ya no queda tanto por explicar. Vuelve a cargar la página.',
  'This is cash you have not explained yet. Say what it went on under Cash.':
    'Esto es efectivo sin explicar. Di en qué se fue en Efectivo.',
  'This account is a wallet: no bank keeps what is in it.': 'Esta cuenta es una cartera: ningún banco guarda lo que hay en ella.',
  'This account is a wallet. Remove it under Cash.': 'Esta cuenta es una cartera. Quítala en Efectivo.',
  'This account is a wallet. Say how much is in it under Cash.': 'Esta cuenta es una cartera. Di cuánto hay en ella en Efectivo.',

  // Loans, a home and other valuables
  'Loan not found': 'No se encontró el préstamo',
  'That day is before the loan starts': 'Ese día es anterior al préstamo',
  'Something about this loan is dated before it starts': 'Hay algo de este préstamo con una fecha anterior a su inicio',
  'What it paid for is not here': 'No se encontró lo que se pagó con el préstamo',
  'This payment belongs to a loan. Take it out of the loan first.': 'Este pago es de un préstamo. Sácalo antes del préstamo.',
  'It needs at least one value': 'Debe quedar al menos un valor',
  'Not found among your valuables': 'No se encontró entre tus bienes',
  'Only a car can be compared with another car': 'Solo un coche se puede comparar con otro coche',
  'There is already a value for that day': 'Ya hay un valor para ese día',
  'One of these categories or bills is no longer there. Load the page again.':
    'Una de estas categorías o recibos ya no existe. Vuelve a cargar la página.',
  'Only an expense can be a cost of your home or car': 'Solo un gasto puede ser un coste de tu casa o coche',
  'There is already a reading for that day': 'Ya hay una lectura para ese día',
  'An odometer never goes back: this does not fit another reading':
    'Un cuentakilómetros nunca retrocede: esto no encaja con otra lectura',
  'That value is not there': 'Ese valor ya no está',
  'The last payment cannot be more than what was borrowed': 'La última cuota no puede ser mayor que lo que te prestaron',
  'Say what the early repayment changed': 'Di qué cambió la amortización anticipada',

  // Profiles, PINs and tokens
  'Invalid or revoked API token': 'El token de API no es válido o se ha revocado',
  'No session token provided': 'No has iniciado sesión',
  'Invalid or expired session': 'La sesión no es válida o ha caducado',
  'API token not found': 'No se encontró el token de API',
  'This request did not come through Home Assistant Ingress.': 'Esta petición no llegó a través de Home Assistant.',
  'Direct access not allowed. Please use Home Assistant Ingress.': 'No se permite el acceso directo. Abre PriPerFin desde Home Assistant.',
  'Profile with this name already exists': 'Ya existe un perfil con ese nombre',
  'Invalid profile name or PIN': 'Nombre de perfil o PIN incorrecto',
  'Profile not found': 'No se encontró el perfil',
  'No profile named "{name}"': 'No hay ningún perfil llamado "{name}"',
  'Profile ID required': 'Falta el perfil',
  'Profile name can only contain letters, numbers, and spaces': 'El nombre del perfil solo puede contener letras, números y espacios',
  'Current PIN is incorrect': 'El PIN actual no es correcto',
  'PIN is incorrect': 'El PIN no es correcto',
  'Cannot delete the last profile. Use "Delete All Data" instead.': 'No se puede eliminar el último perfil. Usa «Eliminar TODOS los datos».',
  'This profile has no PIN reset pending': 'Este perfil no tiene pendiente cambiar el PIN',
  'PIN must be 4-6 digits': 'El PIN debe tener entre 4 y 6 dígitos',
  'PIN must contain only digits': 'El PIN solo puede contener dígitos',
  'PIN cannot be all the same digit': 'El PIN no puede repetir siempre el mismo dígito',
  'PIN cannot contain sequential digits': 'El PIN no puede ser una secuencia de dígitos',
  'PIN is too common, please choose a different one': 'Ese PIN es demasiado común, elige otro',

  // Backups
  'Invalid backup encryption key length.': 'La clave de cifrado de las copias no tiene una longitud válida.',
  'Failed to initialize backup directory.': 'No se pudo preparar la carpeta de las copias de seguridad.',
  'Confirmation to overwrite existing data is required.': 'Falta confirmar que se sobrescriban los datos actuales.',
  'No backup file uploaded.': 'No se recibió ningún archivo.',
  'Decryption key required.': 'Esta copia está cifrada. Escribe su contraseña.',
  'Unsupported encryption format.': 'El cifrado de este archivo no es compatible.',
  'Could not decrypt the backup. The password is wrong or the file is damaged.': 'No se pudo descifrar la copia. La contraseña no es correcta o el archivo está dañado.',
  'This file is not a PriPerFin backup, or it is damaged.': 'Este archivo no es una copia de seguridad de PriPerFin, o está dañado.',
  'Invalid backup: export.json not found. Legacy backups not supported.': 'La copia no es válida: falta export.json. Las copias de versiones muy antiguas no son compatibles.',
  'Invalid filename.': 'El nombre del archivo no es válido.',
  'Backup not found.': 'No se encontró la copia de seguridad.',

  // Bank sync
  'Enable Banking credentials are not configured. Please configure Application ID and Private Key in Settings.': 'Faltan las credenciales de Enable Banking. Introduce el ID de aplicación y la clave privada en Configuración.',
  'Your own application needs both its Application ID and its private key': 'Tu propia aplicación necesita su ID de aplicación y su clave privada',
  'A Redirect URL must be provided or configured in Settings.': 'Falta la URL de redirección. Introdúcela en Configuración.',
  'Bank connection not found or access denied': 'No se encontró la conexión con el banco',
  'Bank connection not found': 'No se encontró la conexión con el banco',
  'PriPerFin account not found': 'No se encontró la cuenta de PriPerFin',
  'Invalid bank account UID': 'El identificador de la cuenta del banco no es válido',
  'Bank account not found on connection': 'La cuenta no está en esta conexión con el banco',
  'This bank account is already linked to "{name}"': 'Esta cuenta del banco ya está vinculada a "{name}"',
  'Invalid RSA private key or Application ID format': 'La clave privada RSA o el ID de aplicación no tienen un formato válido',
  'Failed to communicate with Enable Banking API: {detail}': 'No se pudo conectar con Enable Banking: {detail}',
  'Enable Banking API returned HTTP {status}': 'Enable Banking respondió con el error HTTP {status}',
  'Bank authorization expired. Please re-authenticate in Settings.': 'La autorización del banco ha caducado. Vuelve a autorizarlo en Configuración.',
  'Access to this bank was withdrawn. Connect it again in Settings.': 'Se retiró el acceso a este banco. Vuelve a conectarlo en Configuración.',
  'Bank synchronization failed.': 'No se pudo sincronizar con el banco.',

  // Accounts, categories, budgets, goals
  'accountId is required': 'Falta la cuenta',
  'Account not found': 'No se encontró la cuenta',
  'Account not found or access denied': 'No se encontró la cuenta',
  'Invalid account ID': 'La cuenta no es válida',
  'Balance entry not found or access denied': 'No se encontró el saldo',
  'Category not found': 'No se encontró la categoría',
  'Category not found or access denied': 'No se encontró la categoría',
  'Cost object not found or access denied': 'No se encontró el objeto de coste',
  'Savings goal not found or access denied': 'No se encontró el objetivo',
  'Say which loan or bill it is for': 'Di para qué préstamo o recibo es',
  'There is no such payment to save for': 'No existe ese pago para el que ahorrar',
  'There is nothing left to pay': 'Ya no queda nada por pagar',
  'There is already a goal for it': 'Ya hay un objetivo para ello',
  'The payment has changed. Load the page again.': 'El pago ha cambiado. Vuelve a cargar la página.',
  'It has not been paid yet': 'Todavía no se ha pagado',
  'Only the latest one can be taken back': 'Solo se puede deshacer el último',
  'This goal does not follow a payment': 'Este objetivo no sigue ningún pago',
  'This goal already follows a payment': 'Este objetivo ya sigue un pago',
  'There is already a goal for the safety cushion': 'Ya hay un objetivo para el colchón de seguridad',
  'Choose the essential categories first': 'Elige antes las categorías imprescindibles',
  'There is not enough history yet to work out the amount': 'Todavía no hay historial suficiente para calcular el importe',
  'That is more than the savings no goal has yet': 'Es más de lo que queda por asignar en tus ahorros',
  'This budget does not roll over': 'Este presupuesto no se acumula',
  'Only expense categories have a budget': 'Solo las categorías de gasto tienen presupuesto',
  'month must be YYYY-MM': 'El mes debe tener la forma AAAA-MM',
  'date must be YYYY-MM-DD': 'La fecha debe tener la forma AAAA-MM-DD',

  // Transactions
  'Transaction not found': 'No se encontró la transacción',
  'Transaction not found or access denied': 'No se encontró la transacción',
  'Transaction with ID {id} not found': 'No se encontró la transacción',
  'CSV Import Failed: {detail}': 'No se pudo importar el CSV: {detail}',
  'A transfer leg must stay on an account': 'Un movimiento de una transferencia debe estar en una cuenta',
  'A transfer cannot have both legs on the same account': 'Los dos movimientos de una transferencia no pueden estar en la misma cuenta',
  'From and To accounts must be different': 'Las cuentas de origen y destino deben ser distintas',
  'Source account not found or access denied': 'No se encontró la cuenta de origen',
  'Destination account not found or access denied': 'No se encontró la cuenta de destino',
  'Cannot link a transaction to itself': 'Una transacción no se puede vincular consigo misma',
  'One or both transactions not found': 'No se encontró alguna de las dos transacciones',
  'Transfer transactions must belong to two different accounts': 'Los dos movimientos de una transferencia deben ser de cuentas distintas',
  'One of the transactions is already part of a transfer. Unlink it first.': 'Una de las transacciones ya forma parte de una transferencia. Desvincúlala primero.',
  'Transfer legs must have equal and opposite amounts': 'Los dos movimientos de una transferencia deben tener el mismo importe con signo contrario',
  'Transfer transaction not found': 'No se encontró la transferencia',
  'Transaction already has splits. Use update instead.': 'La transacción ya está dividida.',
  'Splits sum ({sum}) does not match parent amount ({amount})': 'Las divisiones suman {sum} y la transacción es de {amount}',

  // Recurring payments, rules, simulator, suggestions, settings
  'anchorDate must be YYYY-MM-DD': 'La fecha debe tener la forma AAAA-MM-DD',
  'Dates must be YYYY-MM-DD': 'Las fechas deben tener la forma AAAA-MM-DD',
  '{value} is not a date': '{value} no es una fecha',
  'Ask for at most two years': 'Pide dos años como máximo',
  'Say which words the description of its transactions contains': 'Indica qué palabras contiene la descripción de sus transacciones',
  'Recurring payment not found': 'No se encontró el pago recurrente',
  'A similar rule already exists: "{name}". Rules with identical conditions for the same category are not allowed.': 'Ya existe una regla igual: "{name}". No puede haber dos reglas con las mismas condiciones para la misma categoría.',
  'A similar rule already exists: "{name}". Change that one instead.': 'Ya existe una regla igual: "{name}". Cambia esa.',
  'A rule that divides needs at least two parts': 'Una regla que divide necesita al menos dos partes',
  'A rule can divide into {n} parts at most': 'Una regla puede dividir en {n} partes como máximo',
  'Exactly one part has to take the rest': 'Exactamente una parte tiene que llevarse el resto',
  'Every amount and percentage has to be more than zero': 'Todos los importes y porcentajes tienen que ser mayores que cero',
  'The percentages have to leave something for the rest': 'Los porcentajes tienen que dejar algo para el resto',
  'A category or cost object of this rule no longer exists': 'Una categoría u objeto de coste de esta regla ya no existe',
  'This rule divides payments. Choose which ones first.': 'Esta regla divide pagos. Elige primero cuáles.',
  'This rule does not divide payments': 'Esta regla no divide pagos',
  'Rule with ID {id} not found or access denied': 'No se encontró la regla',
  'Rule not found or access denied': 'No se encontró la regla',
  'Rule not found': 'No se encontró la regla',
  'Scenario not found': 'No se encontró el escenario',
  'It has no category': 'No tiene categoría',
  'This suggestion no longer applies': 'Esta sugerencia ya no es válida',
  'The new category needs a name': 'La categoría nueva necesita un nombre',
  '"{key}" is not a setting you can change': '"{key}" no es un ajuste que se pueda cambiar',
};

/** The request fields a person can recognise, for the validator's messages. */
const FIELDS: Record<string, string> = {
  name: 'nombre',
  profileName: 'nombre del perfil',
  pin: 'PIN',
  currentPin: 'PIN actual',
  newPin: 'PIN nuevo',
  amount: 'importe',
  date: 'fecha',
  startDate: 'fecha de inicio',
  endDate: 'fecha de fin',
  description: 'descripción',
  notes: 'notas',
  categoryId: 'categoría',
  parentId: 'grupo padre',
  accountId: 'cuenta',
  fromAccountId: 'cuenta de origen',
  toAccountId: 'cuenta de destino',
  costObjectId: 'objeto de coste',
  icon: 'icono',
  color: 'color',
  type: 'tipo',
  balance: 'saldo',
  initialBalance: 'saldo inicial',
  budget: 'presupuesto',
  targetAmount: 'importe objetivo',
  targetDate: 'fecha objetivo',
  targetMonths: 'meses',
  savedAmount: 'ahorrado',
  day: 'fecha',
  value: 'valor',
  worth: 'valor de hoy',
  firstPayment: 'primera cuota',
  firstReview: 'primera revisión',
  reviewMonths: 'meses entre revisiones',
  months: 'plazo',
  rate: 'interés',
  yearlyChange: 'subida o bajada al año',
};

const EXACT = new Map(Object.entries(SPANISH));
const FIELD_NAMES = new Map(Object.entries(FIELDS));

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The messages with a part that varies, as patterns with named groups. */
const PATTERNS = Object.entries(SPANISH)
  .filter(([english]) => /\{\w+\}/.test(english))
  .map(([english, spanish]) => ({
    pattern: new RegExp(`^${english.split(/(\{\w+\})/).map((part) =>
      /^\{\w+\}$/.test(part) ? `(?<${part.slice(1, -1)}>.+)` : escape(part)).join('')}$`, 's'),
    spanish,
  }));

/**
 * An API error message in the user's language. One that is not known, such as
 * the bank's own words, comes back as it was sent.
 */
export function translateServerError(message: string): string {
  if (i18n.getLocale() !== 'es') return message;
  const exact = EXACT.get(message);
  if (exact) return exact;

  for (const { pattern, spanish } of PATTERNS) {
    const groups = message.match(pattern)?.groups;
    if (groups) return spanish.replace(/\{(\w+)\}/g, (_, name) => groups[name]);
  }

  // class-validator: "amount must be a number", "splits.0.amount should not be empty"
  const field = message.match(/^(?:each value in |property )?([\w.]+) (?:must|should) /)?.[1];
  if (field) {
    const name = field.split('.').pop()!;
    return `El dato «${FIELD_NAMES.get(name) ?? name}» no es válido`;
  }
  return message;
}
