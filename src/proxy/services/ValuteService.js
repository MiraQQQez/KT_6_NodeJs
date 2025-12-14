import DateFormatter from '../../utils/DateFormatter.js';

/**
 * Сервис для обработки данных о валютах
 */
class ValuteService {
  constructor(cbrClient) {
    this.cbrClient = cbrClient;
  }

  normalizeCode(code) {
    return String(code ?? '').trim();
  }

  normalizeIso(iso) {
    return String(iso ?? '').trim().toUpperCase();
  }

  normalizeNumCode(numCode) {
    const s = String(numCode ?? '').trim();
    if (!s) return '';
    const n = parseInt(s, 10);
    return Number.isFinite(n) ? String(n) : s;
  }

  normalizeName(name) {
    return String(name ?? '')
      .trim()
      .toLowerCase()
      .replace(/ё/g, 'е')
      .replace(/\s+/g, ' ');
  }

  /**
   * Получает список всех валют с текущими курсами
   * @returns {Promise<Array>} Массив объектов с полями code, name, value
   */
  async getValutes() {
    try {
      // Получаем текущую дату
      let currentDate = new Date();

      // Получаем список валют один раз
      const enumValutes = await this.cbrClient.enumValutes(false);

      // Получаем курсы на ближайшую доступную дату (на выходных ЦБ часто возвращает пусто)
      let cursOnDate = [];
      for (let i = 0; i < 10; i += 1) {
        cursOnDate = await this.cbrClient.getCursOnDate(currentDate);
        if (Array.isArray(cursOnDate) && cursOnDate.length > 0) {
          break;
        }
        currentDate = new Date(currentDate.getTime());
        currentDate.setDate(currentDate.getDate() - 1);
      }

      // Создаем карту курсов для быстрого поиска
      const cursByCode = new Map();
      const cursByIso = new Map();
      const cursByNumCode = new Map();
      const cursByName = new Map();
      cursOnDate.forEach(curs => {
        const normCode = this.normalizeCode(curs.code);
        const normIso = this.normalizeIso(curs.chCode);
        const normNumCode = this.normalizeNumCode(curs.code);
        const normName = this.normalizeName(curs.name);

        if (normCode) {
          cursByCode.set(normCode, {
            value: curs.value,
            nominal: curs.nominal
          });
        }

        if (normIso) {
          cursByIso.set(normIso, {
            value: curs.value,
            nominal: curs.nominal
          });
        }

        if (normNumCode) {
          cursByNumCode.set(normNumCode, {
            value: curs.value,
            nominal: curs.nominal
          });
        }

        if (normName) {
          cursByName.set(normName, {
            value: curs.value,
            nominal: curs.nominal
          });
        }

        if (!normCode && !normIso) return;
      });

      // Объединяем данные
      const result = enumValutes
        .map((valute) => ({
          ...valute,
          code: this.normalizeCode(valute.code),
          iso: this.normalizeIso(valute.iso),
          numCode: this.normalizeNumCode(valute.numCode),
          _normName: this.normalizeName(valute.name)
        }))
        .map((valute) => {
          const byNum = valute.numCode ? cursByNumCode.get(valute.numCode) : undefined;
          const byIso = !byNum && valute.iso ? cursByIso.get(valute.iso) : undefined;
          const byCode = !byNum && !byIso && valute.code ? cursByCode.get(valute.code) : undefined;
          const byName = !byNum && !byIso && !byCode && valute._normName ? cursByName.get(valute._normName) : undefined;
          const curs = byNum || byIso || byCode || byName;

          return { valute, curs };
        })
        .filter(({ valute, curs }) => Boolean(valute?.code) && Boolean(curs))
        .map(({ valute, curs }) => {
          return {
            code: valute.code,
            name: valute.name,
            value: curs.value / curs.nominal // Нормализуем значение по номиналу
          };
        });

      if (result.length === 0) {
        console.log(`ℹ enumValutes=${enumValutes.length}, cursOnDate=${cursOnDate.length}`);
        console.log('ℹ пример enumValutes:', enumValutes.slice(0, 5));
        console.log('ℹ пример cursOnDate:', cursOnDate.slice(0, 5));
      }

      console.log(`✓ Получено ${result.length} валют с курсами`);
      return result;
    } catch (error) {
      console.error('✗ Ошибка в getValutes:', error.message);
      throw error;
    }
  }

  /**
   * Получает динамику курса валюты за период
   * @param {string} code - Код валюты
   * @param {string} dateFrom - Дата начала периода
   * @param {string} dateTo - Дата конца периода
   * @returns {Promise<Array>} Массив объектов с полями date, value
   */
  async getValute(code, dateFrom, dateTo) {
    try {
      // Парсим даты
      const fromDate = DateFormatter.parseDate(dateFrom);
      const toDate = DateFormatter.parseDate(dateTo);

      // Получаем динамику курса
      const dynamic = await this.cbrClient.getCursDynamic(fromDate, toDate, code);

      // Форматируем результат
      const result = dynamic.map(record => ({
        date: this.formatDate(record.date),
        value: record.value / record.nominal // Нормализуем значение по номиналу
      }));

      console.log(`✓ Получена динамика курса для ${code}: ${result.length} записей`);
      return result;
    } catch (error) {
      console.error('✗ Ошибка в getValute:', error.message);
      throw error;
    }
  }

  /**
   * Форматирует дату из формата ЦБ РФ в dd.MM.yyyy
   * @param {string} dateString - Строка даты
   * @returns {string} Отформатированная дата
   */
  formatDate(dateString) {
    try {
      // Дата приходит в формате dd.MM.yyyy
      if (dateString.includes('.')) {
        return dateString;
      }
      
      // Если дата в другом формате, парсим и форматируем
      const date = new Date(dateString);
      return DateFormatter.toRussianFormat(date);
    } catch (error) {
      return dateString;
    }
  }

  /**
   * Проверяет валидность кода валюты
   * @param {string} code - Код валюты
   * @returns {Promise<boolean>}
   */
  async isValidValuteCode(code) {
    try {
      const valutes = await this.cbrClient.enumValutes(false);
      return valutes.some(v => v.code === code);
    } catch (error) {
      console.error('✗ Ошибка проверки кода валюты:', error.message);
      return false;
    }
  }
}

export default ValuteService;
