import soap from 'soap';
import { parseString } from 'xml2js';
import { promisify } from 'util';

const parseXML = promisify(parseString);

/**
 * SOAP-клиент для взаимодействия с веб-службой ЦБ РФ
 */
class CBRClient {
  constructor() {
    this.wsdlUrl = 'https://www.cbr.ru/DailyInfoWebServ/DailyInfo.asmx?WSDL';
    this.client = null;
  }

  _first(value) {
    if (value === null || value === undefined) return undefined;
    return Array.isArray(value) ? value[0] : value;
  }

  _asArray(value) {
    if (value === null || value === undefined) return [];
    return Array.isArray(value) ? value : [value];
  }

  _toScalar(value) {
    const v = this._first(value);
    if (v === null || v === undefined) return '';
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') return v;
    if (v instanceof Date) return v.toISOString();
    if (Buffer.isBuffer(v)) return v.toString('utf8');
    if (v instanceof Uint8Array) return Buffer.from(v).toString('utf8');

    if (typeof v === 'object') {
      const candidates = [v.$value, v._, v.value, v.text, v.Text];
      for (const c of candidates) {
        if (c === undefined) continue;
        const s = this._toScalar(c);
        if (s !== '') return s;
      }
      try {
        return JSON.stringify(v);
      } catch {
        return String(v);
      }
    }

    return String(v);
  }

  _toNumber(value, fallback = 0) {
    const s = this._toScalar(value);
    const n = typeof s === 'number' ? s : parseFloat(String(s).replace(',', '.'));
    return Number.isFinite(n) ? n : fallback;
  }

  _collectMatchingObjects(node, predicate, acc = []) {
    if (node === null || node === undefined) return acc;

    if (Array.isArray(node)) {
      for (const item of node) this._collectMatchingObjects(item, predicate, acc);
      return acc;
    }

    if (typeof node === 'object') {
      if (predicate(node)) acc.push(node);
      for (const key of Object.keys(node)) {
        this._collectMatchingObjects(node[key], predicate, acc);
      }
      return acc;
    }

    return acc;
  }

  _extractXmlPayload(payload) {
    if (payload === null || payload === undefined) return '';

    if (typeof payload === 'string') return payload;

    if (Buffer.isBuffer(payload)) return payload.toString('utf8');

    // На некоторых версиях node/soap сюда может прилетать Uint8Array
    if (payload instanceof Uint8Array) return Buffer.from(payload).toString('utf8');

    if (Array.isArray(payload)) {
      if (payload.length === 0) return '';
      if (payload.length === 1) return this._extractXmlPayload(payload[0]);
      const found = payload
        .map((v) => this._extractXmlPayload(v))
        .find((s) => typeof s === 'string' && s.trim().startsWith('<'));
      return found ?? this._extractXmlPayload(payload[0]);
    }

    if (typeof payload === 'object') {
      const directCandidates = [
        payload.any,
        payload.Any,
        payload.xml,
        payload.XML,
        payload.innerXML,
        payload.InnerXml,
        payload.text,
        payload.Text,
        payload._,
        payload.$value,
        payload.value,
      ];

      for (const c of directCandidates) {
        if (c === undefined) continue;
        const s = this._extractXmlPayload(c);
        if (typeof s === 'string' && s.trim().startsWith('<')) return s;
      }

      for (const key of Object.keys(payload)) {
        const s = this._extractXmlPayload(payload[key]);
        if (typeof s === 'string' && s.trim().startsWith('<')) return s;
      }

      return String(payload);
    }

    return String(payload);
  }

  async _parseXmlFromSoapResult(possibleXml) {
    // Иногда node-soap уже распарсил XML и вернул объект,
    // а иногда вернул объект-обёртку (например, с полем any), внутри которого лежит XML строка.
    if (possibleXml && typeof possibleXml === 'object' && !Buffer.isBuffer(possibleXml) && !(possibleXml instanceof Uint8Array)) {
      const hasDataKeys =
        ('ValuteData' in possibleXml) ||
        ('Valuta' in possibleXml) ||
        ('ValuteCursDynamic' in possibleXml);

      const extracted = this._extractXmlPayload(possibleXml);
      if (!hasDataKeys && typeof extracted === 'string' && extracted.trim().includes('<')) {
        // упадём ниже и распарсим как XML
        possibleXml = extracted;
      } else {
        return possibleXml;
      }
    }

    const raw = this._extractXmlPayload(possibleXml);
    if (typeof raw !== 'string') {
      throw new Error('Ответ ЦБ РФ не содержит корректный XML');
    }

    // Иногда перед XML бывает BOM или мусорные символы — вырезаем до первого '<'
    let xml = raw.replace(/^\uFEFF/, '');
    const firstTagIndex = xml.indexOf('<');
    if (firstTagIndex > 0) {
      xml = xml.slice(firstTagIndex);
    }

    if (!xml.trim().startsWith('<')) {
      const details = (() => {
        try {
          if (possibleXml && typeof possibleXml === 'object') {
            return `тип=object ключи=${Object.keys(possibleXml).join(',')}`;
          }
          return `тип=${typeof possibleXml}`;
        } catch {
          return 'тип=unknown';
        }
      })();

      console.error('✗ Не удалось извлечь XML из ответа ЦБ РФ:', details);
      console.error('✗ Фрагмент payload:', String(raw).slice(0, 200));
      throw new Error('Ответ ЦБ РФ не содержит корректный XML');
    }

    return parseXML(xml);
  }

  /**
   * Инициализация SOAP-клиента
   */
  async initialize() {
    try {
      this.client = await soap.createClientAsync(this.wsdlUrl);
      console.log('✓ SOAP-клиент ЦБ РФ успешно инициализирован');
    } catch (error) {
      console.error('✗ Ошибка инициализации SOAP-клиента:', error.message);
      throw error;
    }
  }

  /**
   * Получает курсы валют на указанную дату
   * @param {Date} date - Дата для получения курсов
   * @returns {Promise<Array>} Массив объектов с курсами валют
   */
  async getCursOnDate(date) {
    try {
      const [result] = await this.client.GetCursOnDateXMLAsync({
        On_date: date.toISOString()
      });

      // Парсинг XML ответа
      const parsed = await this._parseXmlFromSoapResult(result.GetCursOnDateXMLResult);

      // Извлечение данных о валютах
      const valuteData = this._first(parsed?.ValuteData);
      let valutes = this._asArray(valuteData?.ValuteCursOnDate);

      if (valutes.length === 0) {
        valutes = this._collectMatchingObjects(
          parsed,
          (o) =>
            o &&
            typeof o === 'object' &&
            ('Vcurs' in o) &&
            ('Vnom' in o) &&
            (('Vcode' in o) || ('VCode' in o) || ('ValutaCode' in o) || ('VchCode' in o))
        );
      }
      
      return valutes.map(valute => ({
        code:
          this._toScalar(valute?.Vcode) ||
          this._toScalar(valute?.VCode) ||
          this._toScalar(valute?.ValutaCode) ||
          this._toScalar(valute?.VchCode) ||
          this._toScalar(valute?.VChCode) ||
          '',
        chCode: this._toScalar(valute?.VchCode) || this._toScalar(valute?.VChCode) || '',
        name: this._toScalar(valute?.Vname) || this._toScalar(valute?.VName) || '',
        value: this._toNumber(valute?.Vcurs, 0),
        nominal: parseInt(this._toScalar(valute?.Vnom) || 1)
      }));
    } catch (error) {
      console.error('✗ Ошибка получения курсов валют:', error.message);
      throw error;
    }
  }

  /**
   * Получает список всех валют
   * @param {boolean} seld - Флаг для фильтрации (false - все валюты)
   * @returns {Promise<Array>} Массив объектов с информацией о валютах
   */
  async enumValutes(seld = false) {
    try {
      const [result] = await this.client.EnumValutesXMLAsync({
        Seld: seld
      });

      // Парсинг XML ответа
      const parsed = await this._parseXmlFromSoapResult(result.EnumValutesXMLResult);

      // Извлечение данных о валютах
      const valuta = this._first(parsed?.Valuta);
      let valutes = this._asArray(valuta?.Item);

      if (valutes.length === 0) {
        valutes = this._collectMatchingObjects(
          parsed,
          (o) =>
            o &&
            typeof o === 'object' &&
            (('VCode' in o) || ('Vcode' in o) || ('ValuteCode' in o) || ('VISO' in o) || ('VchCode' in o)) &&
            (('Vname' in o) || ('VName' in o))
        );
      }
      
      return valutes.map(valute => ({
        code:
          this._toScalar(valute?.VCode) ||
          this._toScalar(valute?.Vcode) ||
          this._toScalar(valute?.ValuteCode) ||
          this._toScalar(valute?.VchCode) ||
          this._toScalar(valute?.VChCode) ||
          '',
        name: this._toScalar(valute?.Vname) || this._toScalar(valute?.VName) || '',
        engName: this._toScalar(valute?.VEngname) || '',
        nominal: parseInt(this._toScalar(valute?.Vnom) || 1),
        iso:
          this._toScalar(valute?.VISO) ||
          this._toScalar(valute?.VchCode) ||
          this._toScalar(valute?.VChCode) ||
          this._toScalar(valute?.VCharCode) ||
          this._toScalar(valute?.VISOCharCode) ||
          this._toScalar(valute?.VISO_Char_Code) ||
          '',
        numCode:
          this._toScalar(valute?.VNumCode) ||
          this._toScalar(valute?.VNumcode) ||
          this._toScalar(valute?.VISO_Num_Code) ||
          this._toScalar(valute?.VISONumCode) ||
          ''
      }));
    } catch (error) {
      console.error('✗ Ошибка получения списка валют:', error.message);
      throw error;
    }
  }

  /**
   * Получает динамику курса валюты за период
   * @param {Date} fromDate - Дата начала периода
   * @param {Date} toDate - Дата конца периода
   * @param {string} valuteCode - Код валюты
   * @returns {Promise<Array>} Массив объектов с курсами по датам
   */
  async getCursDynamic(fromDate, toDate, valuteCode) {
    try {
      const [result] = await this.client.GetCursDynamicXMLAsync({
        FromDate: fromDate.toISOString(),
        ToDate: toDate.toISOString(),
        ValutaCode: valuteCode
      });

      // Парсинг XML ответа
      const parsed = await this._parseXmlFromSoapResult(result.GetCursDynamicXMLResult);

      // Извлечение данных о курсах
      const valuteCursDynamic = this._first(parsed?.ValuteCursDynamic);
      let records = this._asArray(valuteCursDynamic?.ValuteCursRecord);

      if (records.length === 0) {
        records = this._collectMatchingObjects(
          parsed,
          (o) =>
            o &&
            typeof o === 'object' &&
            ('Vcurs' in o) &&
            (('Vnom' in o) || ('Vnominal' in o)) &&
            (('$' in o && o.$ && ('CurDate' in o.$)) || ('CurDate' in o) || ('CursDate' in o))
        );
      }
      
      return records.map(record => ({
        date: this._toScalar(record?.$?.CurDate) || this._toScalar(record?.CurDate) || this._toScalar(record?.CursDate) || '',
        value: this._toNumber(record?.Vcurs, 0),
        nominal: parseInt(this._toScalar(record?.Vnom) || 1)
      }));
    } catch (error) {
      console.error('✗ Ошибка получения динамики курса:', error.message);
      throw error;
    }
  }

  /**
   * Проверяет, инициализирован ли клиент
   * @returns {boolean}
   */
  isInitialized() {
    return this.client !== null;
  }
}

export default CBRClient;
