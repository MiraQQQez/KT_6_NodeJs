import soap from 'soap';

/**
 * SOAP-клиент пользователя для отправки запросов к прокси-серверу
 */
class UserClient {
  constructor(proxyUrl = 'http://localhost:8000/soap?wsdl') {
    this.proxyUrl = proxyUrl;
    this.client = null;
  }

  /**
   * Инициализация SOAP-клиента
   */
  async initialize() {
    try {
      console.log('🔌 Подключение к прокси-серверу...');
      this.client = await soap.createClientAsync(this.proxyUrl);
      console.log('✓ Успешное подключение к прокси-серверу');
    } catch (error) {
      console.error('✗ Ошибка подключения к прокси-серверу:', error.message);
      console.error('💡 Убедитесь, что прокси-сервер запущен (npm run start:proxy)');
      throw error;
    }
  }

  /**
   * Получает список всех валют с текущими курсами
   * @returns {Promise<Array>} Массив объектов с полями code, name, value
   */
  async getValutes() {
    try {
      console.log('\n📤 Отправка запроса getValutes...');
      const [result] = await this.client.getValutesAsync({ dummy: '' });
      
      // Парсим JSON ответ
      const valutes = JSON.parse(result.result);
      
      console.log('✓ Получен список валют:');
      console.log('─'.repeat(80));
      console.table(valutes.slice(0, 10)); // Показываем первые 10 для наглядности
      console.log(`\n📊 Всего валют: ${valutes.length}`);
      
      return valutes;
    } catch (error) {
      console.error('✗ Ошибка получения списка валют:', error.message);
      throw error;
    }
  }

  /**
   * Получает динамику курса валюты за период
   * @param {string} code - Код валюты (например, "R01235")
   * @param {string} dateFrom - Дата начала периода
   * @param {string} dateTo - Дата конца периода
   * @returns {Promise<Array>} Массив объектов с полями date, value
   */
  async getValute(code, dateFrom, dateTo) {
    try {
      console.log(`\n📤 Отправка запроса getValute для ${code}...`);
      console.log(`   Период: ${dateFrom} - ${dateTo}`);
      
      const [result] = await this.client.getValuteAsync({
        code: code,
        dateFrom: dateFrom,
        dateTo: dateTo
      });
      
      // Парсим JSON ответ
      const dynamic = JSON.parse(result.result);
      
      console.log('✓ Получена динамика курса:');
      console.log('─'.repeat(80));
      console.table(dynamic);
      console.log(`\n📊 Всего записей: ${dynamic.length}`);
      
      return dynamic;
    } catch (error) {
      console.error('✗ Ошибка получения динамики курса:', error.message);
      throw error;
    }
  }

  /**
   * Демонстрация работы клиента
   */
  async demo() {
    try {
      await this.initialize();

      console.log('\n' + '='.repeat(80));
      console.log('🎯 ДЕМОНСТРАЦИЯ РАБОТЫ SOAP-КЛИЕНТА');
      console.log('='.repeat(80));

      // 1. Получаем список всех валют
      console.log('\n📋 Тест 1: Получение списка всех валют');
      const valutes = await this.getValutes();

      // 2. Получаем динамику курса доллара США за период
      console.log('\n📈 Тест 2: Получение динамики курса доллара США');
      const usdCode = 'R01235'; // Код доллара США
      const dateFrom = '01.12.2024';
      const dateTo = '14.12.2024';
      await this.getValute(usdCode, dateFrom, dateTo);

      // 3. Получаем динамику курса евро за период
      console.log('\n📈 Тест 3: Получение динамики курса евро');
      const eurCode = 'R01239'; // Код евро
      await this.getValute(eurCode, dateFrom, dateTo);

      console.log('\n' + '='.repeat(80));
      console.log('✅ ВСЕ ТЕСТЫ УСПЕШНО ВЫПОЛНЕНЫ');
      console.log('='.repeat(80) + '\n');

    } catch (error) {
      console.error('\n❌ ОШИБКА ВЫПОЛНЕНИЯ ДЕМОНСТРАЦИИ:', error.message);
      process.exit(1);
    }
  }
}

// Запуск демонстрации
const client = new UserClient();
client.demo().catch(error => {
  console.error('✗ Критическая ошибка:', error);
  process.exit(1);
});

export default UserClient;
