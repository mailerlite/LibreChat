/**
 * Enhanced logger that sends errors directly to Sentry
 * This bypasses Winston transport issues and gives us full control
 */

const { logger } = require('@librechat/data-schemas');
const { Sentry, isSentryEnabled } = require('~/config/sentry');

/**
 * Extract MCP/Tool tags from error message
 */
function extractTags(message) {
  const tags = {};
  
  // Extract MCP tags
  if (message.includes('[MCP]')) {
    tags['mcp.error'] = true;
    
    // Extract server: [MCP][server-name]
    const serverMatch = message.match(/\[MCP\]\[([^\]]+)\]/);
    if (serverMatch) {
      tags['mcp.server'] = serverMatch[1];
    }
    
    // Extract tool: [MCP][server][tool-name]
    const toolMatch = message.match(/\[MCP\]\[[^\]]+\]\[([^\]]+)\]/);
    if (toolMatch) {
      tags['mcp.tool'] = toolMatch[1];
    }
  }
  
  // Extract Tool Validation tags
  if (message.includes('[Tool Schema Validation]')) {
    tags['tool.validation_error'] = true;
    
    const toolMatch = message.match(/\[Tool Schema Validation\]\[([^\]]+)\]/);
    if (toolMatch) {
      tags['tool.name'] = toolMatch[1];
    }
  }
  
  // Extract Agent Error tags
  if (message.includes('[Agent Error]')) {
    tags['agent.error'] = true;
    
    const agentMatch = message.match(/\[Agent Error\]\[([^\]]+)\]/);
    if (agentMatch) {
      tags['agent.name'] = agentMatch[1];
    }
  }
  
  return tags;
}

/**
 * Extract user ID from error message
 */
function extractUser(message) {
  const userMatch = message.match(/\[User:\s*([^\]]+)\]/);
  if (userMatch) {
    return { id: userMatch[1] };
  }
  return null;
}

/**
 * Send error to Sentry with proper context
 */
function sendToSentry(level, message, error, metadata = {}) {
  if (!isSentryEnabled || !Sentry) {
    return;
  }
  
  try {
    const tags = extractTags(message);
    const user = extractUser(message);
    
    Sentry.withScope((scope) => {
      // Set level
      scope.setLevel(level);
      
      // Add tags
      Object.keys(tags).forEach(key => {
        scope.setTag(key, tags[key]);
      });
      
      // Add user
      if (user) {
        scope.setUser(user);
      }
      
      // Add metadata as context
      if (Object.keys(metadata).length > 0) {
        scope.setContext('extra', metadata);
      }
      
      // Send to Sentry
      if (error && error instanceof Error) {
        Sentry.captureException(error, {
          contexts: {
            message: { originalMessage: message },
          },
        });
      } else {
        Sentry.captureMessage(message, level);
      }
    });
  } catch (err) {
    console.error('[sentryLogger] Failed to send error:', err);
  }
}

/**
 * Enhanced logger methods that also send to Sentry
 */
const sentryLogger = {
  // Pass-through methods for info/debug (no Sentry)
  info: (...args) => logger.info(...args),
  debug: (...args) => logger.debug(...args),
  verbose: (...args) => logger.verbose(...args),
  
  // Enhanced warn - sends to both Winston and Sentry
  warn: (message, metadata = {}) => {
    logger.warn(message, metadata);
    sendToSentry('warning', message, null, metadata);
  },
  
  // Enhanced error - sends to both Winston and Sentry
  error: (message, errorOrMetadata = {}) => {
    // Determine if second param is an Error or metadata
    const isError = errorOrMetadata instanceof Error;
    const error = isError ? errorOrMetadata : null;
    
    // Extract metadata - if it's an error, extract its properties (like .context)
    let metadata = {};
    if (isError) {
      // Extract custom properties from error object (like .context, .code, etc.)
      const errorProps = Object.keys(errorOrMetadata);
      errorProps.forEach(key => {
        // Skip standard Error properties
        if (!['name', 'message', 'stack'].includes(key)) {
          metadata[key] = errorOrMetadata[key];
        }
      });
    } else {
      metadata = errorOrMetadata;
    }
    
    // Log to Winston
    if (error) {
      logger.error(message, error);
    } else {
      logger.error(message, metadata);
    }
    
    // Send to Sentry
    sendToSentry('error', message, error, metadata);
  },
};

module.exports = sentryLogger;

