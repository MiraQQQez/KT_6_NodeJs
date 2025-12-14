import soap from 'soap';
import express from 'express';
import http from 'http';
import { writeFileSync, readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import CBRClient from './CBRClient.js';
import ValuteService from './services/ValuteService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

/**
 * SOAP-сервер (прокси) для обработки запросов от пользователя
 */
class ProxyServer {
  constructor(port = 8000) {
    this.port = port;
    this.app = express();
    this.cbrClient = new CBRClient();
    this.valuteService = null;
  }

  /**
   * Инициализация сервера
   */
  async initialize() {
    try {
      console.log('🚀 Запуск прокси-сервера...');
      
      // Инициализируем клиент ЦБ РФ
      await this.cbrClient.initialize();
      
      // Создаем сервис для работы с валютами
      this.valuteService = new ValuteService(this.cbrClient);
      
      // Настраиваем SOAP сервис
      this.setupSOAPService();
      
      console.log('✓ Прокси-сервер успешно инициализирован');
    } catch (error) {
      console.error('✗ Ошибка инициализации прокси-сервера:', error.message);
      throw error;
    }
  }

  /**
   * Создает WSDL файл
   */
  createWSDLFile() {
    // WSDL определение для нашего прокси-сервера
    const wsdl = `<?xml version="1.0" encoding="UTF-8"?>
<definitions name="ProxyService"
             targetNamespace="http://localhost:8000/wsdl"
             xmlns="http://schemas.xmlsoap.org/wsdl/"
             xmlns:soap="http://schemas.xmlsoap.org/wsdl/soap/"
             xmlns:tns="http://localhost:8000/wsdl"
             xmlns:xsd="http://www.w3.org/2001/XMLSchema">

  <types>
    <xsd:schema targetNamespace="http://localhost:8000/wsdl"/>
  </types>

  <message name="getValutesRequest">
    <part name="dummy" type="xsd:string"/>
  </message>
  <message name="getValutesResponse">
    <part name="result" type="xsd:string"/>
  </message>

  <message name="getValuteRequest">
    <part name="code" type="xsd:string"/>
    <part name="dateFrom" type="xsd:string"/>
    <part name="dateTo" type="xsd:string"/>
  </message>
  <message name="getValuteResponse">
    <part name="result" type="xsd:string"/>
  </message>

  <portType name="ProxyServicePortType">
    <operation name="getValutes">
      <input message="tns:getValutesRequest"/>
      <output message="tns:getValutesResponse"/>
    </operation>
    <operation name="getValute">
      <input message="tns:getValuteRequest"/>
      <output message="tns:getValuteResponse"/>
    </operation>
  </portType>

  <binding name="ProxyServiceBinding" type="tns:ProxyServicePortType">
    <soap:binding style="rpc" transport="http://schemas.xmlsoap.org/soap/http"/>
    <operation name="getValutes">
      <soap:operation soapAction="getValutes"/>
      <input>
        <soap:body use="encoded" namespace="http://localhost:8000/wsdl" encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"/>
      </input>
      <output>
        <soap:body use="encoded" namespace="http://localhost:8000/wsdl" encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"/>
      </output>
    </operation>
    <operation name="getValute">
      <soap:operation soapAction="getValute"/>
      <input>
        <soap:body use="encoded" namespace="http://localhost:8000/wsdl" encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"/>
      </input>
      <output>
        <soap:body use="encoded" namespace="http://localhost:8000/wsdl" encodingStyle="http://schemas.xmlsoap.org/soap/encoding/"/>
      </output>
    </operation>
  </binding>

  <service name="ProxyService">
    <documentation>SOAP Proxy Service для ЦБ РФ</documentation>
    <port name="ProxyServicePort" binding="tns:ProxyServiceBinding">
      <soap:address location="http://localhost:8000/soap"/>
    </port>
  </service>
</definitions>`;

    // Сохраняем WSDL в файл
    const wsdlPath = join(__dirname, 'proxy.wsdl');
    writeFileSync(wsdlPath, wsdl, 'utf8');
    return wsdlPath;
  }

  /**
   * Настройка SOAP сервиса
   */
  setupSOAPService() {
    // Создаем WSDL файл
    const wsdlPath = this.createWSDLFile();

    // Определяем сервисы
    const service = {
      ProxyService: {
        ProxyServicePort: {
          /**
           * Получает список всех валют с текущими курсами
           */
          getValutes: async (args) => {
            try {
              console.log('📥 Получен запрос getValutes');
              const result = await this.valuteService.getValutes();
              const jsonResult = JSON.stringify(result, null, 2);
              console.log('📤 Отправка ответа getValutes');
              return { result: jsonResult };
            } catch (error) {
              console.error('✗ Ошибка в getValutes:', error.message);
              throw new Error(error.message);
            }
          },

          /**
           * Получает динамику курса валюты за период
           */
          getValute: async (args) => {
            try {
              console.log('📥 Получен запрос getValute:', args);
              const { code, dateFrom, dateTo } = args;
              
              // Валидация параметров
              if (!code || !dateFrom || !dateTo) {
                throw new Error('Не указаны обязательные параметры: code, dateFrom, dateTo');
              }

              const result = await this.valuteService.getValute(code, dateFrom, dateTo);
              const jsonResult = JSON.stringify(result, null, 2);
              console.log('📤 Отправка ответа getValute');
              return { result: jsonResult };
            } catch (error) {
              console.error('✗ Ошибка в getValute:', error.message);
              throw new Error(error.message);
            }
          }
        }
      }
    };

    // Читаем WSDL из файла
    const wsdlXML = readFileSync(wsdlPath, 'utf8');

    // ВАЖНО: node-soap должен быть повешен на raw http.Server.
    // Также нельзя, чтобы express отвечал 404 на /soap (иначе WSDL и SOAP вызовы не дойдут до node-soap).
    const httpServer = http.createServer((req, res) => {
      if (req?.url && req.url.startsWith('/soap')) {
        return;
      }

      this.app(req, res);
    });

    // Создаем SOAP сервер ДО обработки запросов
    soap.listen(httpServer, '/soap', service, wsdlXML);

    // Запускаем HTTP сервер
    httpServer.listen(this.port, () => {
      console.log(`✓ SOAP-сервер запущен на http://localhost:${this.port}`);
      console.log(`✓ WSDL доступен по адресу: http://localhost:${this.port}/soap?wsdl`);
    });
  }

  /**
   * Запуск сервера
   */
  async start() {
    await this.initialize();
  }
}

// Запуск сервера
const server = new ProxyServer(8000);
server.start().catch(error => {
  console.error('✗ Критическая ошибка запуска сервера:', error);
  process.exit(1);
});

export default ProxyServer;
