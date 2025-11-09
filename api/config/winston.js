const path = require('path');
const winston = require('winston');
const Transport = require('winston-transport');
require('winston-daily-rotate-file');
const { redactFormat, redactMessage, debugTraverse, jsonTruncateFormat } = require('./parsers');

const logDir = path.join(__dirname, '..', 'logs');

const { NODE_ENV, DEBUG_LOGGING = true, CONSOLE_JSON = false, DEBUG_CONSOLE = false } = process.env;

const useConsoleJson =
  (typeof CONSOLE_JSON === 'string' && CONSOLE_JSON?.toLowerCase() === 'true') ||
  CONSOLE_JSON === true;

const useDebugConsole =
  (typeof DEBUG_CONSOLE === 'string' && DEBUG_CONSOLE?.toLowerCase() === 'true') ||
  DEBUG_CONSOLE === true;

const useDebugLogging =
  (typeof DEBUG_LOGGING === 'string' && DEBUG_LOGGING?.toLowerCase() === 'true') ||
  DEBUG_LOGGING === true;

const levels = {
  error: 0,
  warn: 1,
  info: 2,
  http: 3,
  verbose: 4,
  debug: 5,
  activity: 6,
  silly: 7,
};

winston.addColors({
  info: 'green', // fontStyle color
  warn: 'italic yellow',
  error: 'red',
  debug: 'blue',
});

const level = () => {
  const env = NODE_ENV || 'development';
  const isDevelopment = env === 'development';
  return isDevelopment ? 'debug' : 'warn';
};

// Custom format to extract MCP and Tool Validation tags from log messages
// This must run BEFORE Sentry transport to ensure tags are available
const extractMCPTags = winston.format((info) => {
  const message = typeof info.message === 'string' ? info.message : '';
  
  // Check for MCP errors
  if (message.includes('[MCP]')) {
    info.tags = {
      ...info.tags,
      'mcp.error': true,
    };
    
    // Extract server and tool: [MCP][server-name][tool-name]
    const mcpMatch = message.match(/\[MCP\]\[([^\]]+)\]\[([^\]]+)\]/);
    if (mcpMatch) {
      info.tags['mcp.server'] = mcpMatch[1];
      info.tags['mcp.tool'] = mcpMatch[2];
    }
    
    // Extract user ID
    const userMatch = message.match(/\[User:\s*([^\]]+)\]/);
    if (userMatch) {
      info.user = {
        ...info.user,
        id: userMatch[1],
      };
    }
    
  }
  
  // Check for Tool Schema Validation errors
  if (message.includes('[Tool Schema Validation]')) {
    info.tags = {
      ...info.tags,
      'tool.validation_error': true,
    };
    
    // Extract tool name: [Tool Schema Validation][tool-name]
    const toolMatch = message.match(/\[Tool Schema Validation\]\[([^\]]+)\]/);
    if (toolMatch) {
      info.tags['tool.name'] = toolMatch[1];
    }
    
    // Extract user ID
    const userMatch = message.match(/\[User:\s*([^\]]+)\]/);
    if (userMatch) {
      info.user = {
        ...info.user,
        id: userMatch[1],
      };
    }
  }
  
  // Check for Agent errors
  if (message.includes('[Agent Error]')) {
    info.tags = {
      ...info.tags,
      'agent.error': true,
    };
    
    // Extract agent name: [Agent Error][agent-name]
    const agentMatch = message.match(/\[Agent Error\]\[([^\]]+)\]/);
    if (agentMatch) {
      info.tags['agent.name'] = agentMatch[1];
    }
    
    // Check for graph recursion errors
    if (message.includes('Graph recursion limit reached') || 
        info.error?.code === 'GRAPH_RECURSION_LIMIT' ||
        info.error?.name === 'GraphRecursionError') {
      info.tags['agent.recursion_limit'] = true;
    }
    
    // Extract user ID
    const userMatch = message.match(/\[User:\s*([^\]]+)\]/);
    if (userMatch) {
      info.user = {
        ...info.user,
        id: userMatch[1],
      };
    }
  }
  
  return info;
});

const fileFormat = winston.format.combine(
  extractMCPTags(), // Extract tags FIRST before other processing
  redactFormat(),
  winston.format.timestamp({ format: () => new Date().toISOString() }),
  winston.format.errors({ stack: true }),
  winston.format.splat(),
  // redactErrors(),
);

const transports = [
  new winston.transports.DailyRotateFile({
    level: 'error',
    filename: `${logDir}/error-%DATE%.log`,
    datePattern: 'YYYY-MM-DD',
    zippedArchive: true,
    maxSize: '20m',
    maxFiles: '14d',
    format: fileFormat,
  }),
];

if (useDebugLogging) {
  transports.push(
    new winston.transports.DailyRotateFile({
      level: 'debug',
      filename: `${logDir}/debug-%DATE%.log`,
      datePattern: 'YYYY-MM-DD',
      zippedArchive: true,
      maxSize: '20m',
      maxFiles: '14d',
      format: winston.format.combine(fileFormat, debugTraverse),
    }),
  );
}

// Note: Winston transport removed - use sentryLogger for direct Sentry integration
// The Winston transport was not reliably sending events to Sentry
// Use require('~/utils/sentryLogger') for errors that need Sentry tracking

const consoleFormat = winston.format.combine(
  redactFormat(),
  winston.format.colorize({ all: true }),
  winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
  // redactErrors(),
  winston.format.printf((info) => {
    const message = `${info.timestamp} ${info.level}: ${info.message}`;
    if (info.level.includes('error')) {
      return redactMessage(message);
    }

    return message;
  }),
);

// Determine console log level
let consoleLogLevel = 'info';
if (useDebugConsole) {
  consoleLogLevel = 'debug';
}

if (useDebugConsole) {
  transports.push(
    new winston.transports.Console({
      level: consoleLogLevel,
      format: useConsoleJson
        ? winston.format.combine(fileFormat, jsonTruncateFormat(), winston.format.json())
        : winston.format.combine(fileFormat, debugTraverse),
    }),
  );
} else if (useConsoleJson) {
  transports.push(
    new winston.transports.Console({
      level: consoleLogLevel,
      format: winston.format.combine(fileFormat, jsonTruncateFormat(), winston.format.json()),
    }),
  );
} else {
  transports.push(
    new winston.transports.Console({
      level: consoleLogLevel,
      format: consoleFormat,
    }),
  );
}

const logger = winston.createLogger({
  level: level(),
  levels,
  transports,
});

module.exports = logger;
