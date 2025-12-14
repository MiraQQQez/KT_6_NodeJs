/**
 * Класс для форматирования дат
 */
class DateFormatter {
  /**
   * Преобразует дату в формат dd.MM.yyyy
   * @param {Date} date - Объект даты
   * @returns {string} Дата в формате dd.MM.yyyy
   */
  static toRussianFormat(date) {
    const day = String(date.getDate()).padStart(2, '0');
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const year = date.getFullYear();
    return `${day}.${month}.${year}`;
  }

  /**
   * Преобразует строку даты в объект Date
   * @param {string} dateString - Строка даты (поддерживает различные форматы)
   * @returns {Date} Объект даты
   */
  static parseDate(dateString) {
    // Поддержка различных форматов: dd.MM.yyyy, yyyy-MM-dd, dd/MM/yyyy
    const formats = [
      /^(\d{2})\.(\d{2})\.(\d{4})$/, // dd.MM.yyyy
      /^(\d{4})-(\d{2})-(\d{2})$/,   // yyyy-MM-dd
      /^(\d{2})\/(\d{2})\/(\d{4})$/  // dd/MM/yyyy
    ];

    for (const format of formats) {
      const match = dateString.match(format);
      if (match) {
        if (format === formats[0] || format === formats[2]) {
          // dd.MM.yyyy или dd/MM/yyyy
          const [, day, month, year] = match;
          return new Date(year, month - 1, day);
        } else {
          // yyyy-MM-dd
          const [, year, month, day] = match;
          return new Date(year, month - 1, day);
        }
      }
    }

    // Если формат не распознан, пытаемся использовать стандартный парсер
    return new Date(dateString);
  }

  /**
   * Преобразует дату в ISO формат для SOAP запросов
   * @param {Date} date - Объект даты
   * @returns {string} Дата в ISO формате
   */
  static toISOFormat(date) {
    return date.toISOString();
  }
}

export default DateFormatter;
