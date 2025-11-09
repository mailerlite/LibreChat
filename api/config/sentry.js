const Sentry = require('@sentry/node');

const {
  SENTRY_DSN,
  SENTRY_ENVIRONMENT = 'production',
  SENTRY_RELEASE,
  SENTRY_TRACES_SAMPLE_RATE = '0.1',
  SENTRY_PROFILES_SAMPLE_RATE = '0.1',
  NODE_ENV = 'production',
  SENTRY_ENABLED = 'false',
} = process.env;

const isSentryEnabled =
  (typeof SENTRY_ENABLED === 'string' && SENTRY_ENABLED?.toLowerCase() === 'true') ||
  SENTRY_ENABLED === true;

/**
 * Initialize Sentry for error tracking and performance monitoring
 * @returns {boolean} Whether Sentry was successfully initialized
 */
function initializeSentry() {
  if (!isSentryEnabled) {
    console.log('Sentry is disabled. Set SENTRY_ENABLED=true to enable.');
    return false;
  }

  if (!SENTRY_DSN) {
    console.warn(
      'Sentry DSN not configured. Please set SENTRY_DSN environment variable to enable error tracking.',
    );
    return false;
  }

  try {
    Sentry.init({
      dsn: SENTRY_DSN,
      environment: SENTRY_ENVIRONMENT,
      release: SENTRY_RELEASE,

      // Performance Monitoring - Disabled (we filter all transactions in beforeSend)
      // Set to 0 to avoid capturing transaction traces since we only want errors
      tracesSampleRate: 0,

      // Profiling - Disabled
      profilesSampleRate: 0,

      integrations: [
        // Automatically instrument Node.js libraries and frameworks
        // Disable http integration to prevent transaction/span creation for HTTP calls
        Sentry.httpIntegration({
          tracing: false, // Disable HTTP tracing entirely
        }),
        Sentry.expressIntegration({
          tracing: false, // Disable Express tracing
        }),
        Sentry.mongooseIntegration(),
        Sentry.redisIntegration(),
      ],

      // Breadcrumb hook to debug what winston is sending
      beforeBreadcrumb(breadcrumb, hint) {
        if (NODE_ENV === 'development' && breadcrumb.message?.includes('[MCP]')) {
          console.log('[Sentry beforeBreadcrumb] MCP breadcrumb:', breadcrumb);
        }
        return breadcrumb;
      },

      // Don't send PII (Personally Identifiable Information)
      beforeSend(event, hint) {

        // Filter out HTTP transaction traces and spans (performance monitoring)
        // We only want actual ERRORS, not successful HTTP calls
        if (event.type === 'transaction') {
          // Drop ALL transaction events - we disabled tracing above
          return null;
        }

        // Also filter transaction-related events that might come through
        if (event.contexts?.trace?.op?.includes('http') || 
            event.contexts?.trace?.op?.includes('request')) {
          return null;
        }

        // Filter out sensitive data
        if (event.request?.headers) {
          delete event.request.headers.authorization;
          delete event.request.headers.cookie;
          delete event.request.headers['x-api-key'];
        }

        // Filter sensitive query parameters
        if (event.request?.query_string) {
          const sensitiveParams = ['token', 'password', 'api_key', 'apikey'];
          let queryString = event.request.query_string;
          sensitiveParams.forEach((param) => {
            const regex = new RegExp(`${param}=[^&]*`, 'gi');
            queryString = queryString.replace(regex, `${param}=[REDACTED]`);
          });
          event.request.query_string = queryString;
        }

        // Comprehensive check for MCP errors
        // Winston transport may put messages in different places, so check all locations
        const getErrorMessage = () => {
          const locations = [];
          
          // Check event.message (string or object)
          if (typeof event.message === 'string') {
            locations.push(event.message);
          }
          if (typeof event.message === 'object' && event.message?.formatted) {
            locations.push(event.message.formatted);
          }
          
          // Check exception values
          if (event.exception?.values?.[0]?.value) {
            locations.push(event.exception.values[0].value);
          }
          
          // Check extra/contexts (Winston may put log data here)
          if (event.extra?.message) {
            locations.push(event.extra.message);
          }
          if (event.contexts?.log?.message) {
            locations.push(event.contexts.log.message);
          }
          
          // Check winston metadata (where our custom Winston transport may place the log message)
          if (event.contexts?.winston?.message) {
            locations.push(event.contexts.winston.message);
          }
          
          // Check breadcrumbs for winston messages
          if (event.breadcrumbs?.length > 0) {
            const lastBreadcrumb = event.breadcrumbs[event.breadcrumbs.length - 1];
            if (lastBreadcrumb?.message) {
              locations.push(lastBreadcrumb.message);
            }
          }
          
          // Check original exception
          if (hint?.originalException?.message) {
            locations.push(hint.originalException.message);
          }
          
          // Check all extra keys for winston log data
          if (event.extra) {
            Object.keys(event.extra).forEach(key => {
              if (typeof event.extra[key] === 'string') {
                locations.push(event.extra[key]);
              }
            });
          }
          
          // Return all found messages joined, for comprehensive search
          return locations.join(' ');
        };

        const errorMessage = getErrorMessage();
        const isMCPError = errorMessage.includes('[MCP]');
        const isToolValidationError = errorMessage.includes('[Tool Schema Validation]');

        // Allow MCP errors through - they're important for debugging
        // If it's an MCP error, always capture it regardless of error type
        if (isMCPError) {
          // Add Sentry tags for better filtering and organization
          event.tags = {
            ...event.tags,
            'mcp.error': true,
          };

          // Extract server name from error message if possible
          const serverMatch = errorMessage.match(/\[MCP\](?:\[User: [^\]]+\])?\[([^\]]+)\]/);
          if (serverMatch) {
            event.tags['mcp.server'] = serverMatch[1];
          }

          // Extract tool name from error message if possible
          const toolMatch = errorMessage.match(/\[([^\]]+)\]\s+(?:tool call failed|Error calling MCP tool)/i);
          if (toolMatch) {
            event.tags['mcp.tool'] = toolMatch[1];
          }

          // Extract user ID if present
          const userMatch = errorMessage.match(/\[User:\s*([^\]]+)\]/);
          if (userMatch) {
            event.user = {
              ...event.user,
              id: userMatch[1],
            };
          }

          return event;
        }

        // Allow tool schema validation errors through - important for debugging
        if (isToolValidationError) {
          event.tags = {
            ...event.tags,
            'tool.validation_error': true,
          };

          // Extract tool name
          const toolMatch = errorMessage.match(/\[Tool Schema Validation\]\[([^\]]+)\]/);
          if (toolMatch) {
            event.tags['tool.name'] = toolMatch[1];
          }

          // Extract user ID
          const userMatch = errorMessage.match(/\[User:\s*([^\]]+)\]/);
          if (userMatch) {
            event.user = {
              ...event.user,
              id: userMatch[1],
            };
          }

          return event;
        }

        // Filter non-MCP errors
        if (hint?.originalException?.message?.includes('fetch failed')) {
          // Don't send Meilisearch connection errors
          return null;
        }

        // Filter out network errors only if they're NOT MCP-related
        // Check error code from multiple possible locations
        const errorCode = hint?.originalException?.code || 
                         hint?.originalException?.errno;
        // Also check if the error message contains network error codes
        const hasNetworkErrorCode = errorMessage && 
          ['ECONNREFUSED', 'ENOTFOUND', 'ETIMEDOUT', 'ECONNRESET'].some(code => 
            errorMessage.includes(code)
          );
        
        const networkErrors = ['ECONNREFUSED', 'ENOTFOUND', 'ETIMEDOUT', 'ECONNRESET'];
        if ((errorCode && networkErrors.includes(errorCode)) || hasNetworkErrorCode) {
          // Network error but not MCP-related - filter it out
          return null;
        }

        // Handle cancellation/abort errors
        // Check if this is an abort/cancellation error
        const isAbortError = 
          hint?.originalException?.name === 'AbortError' ||
          errorMessage.includes('operation was aborted') ||
          errorMessage.includes('The operation was aborted');
        
        if (isAbortError) {
          // ALLOW cancellation errors - tag them for filtering in Sentry dashboard
          event.tags = {
            ...event.tags,
            'error.type': 'cancellation',
            'error.user_initiated': true,
          };
          
          // Add context to help identify UI vs server cancellations
          if (!event.exception?.values?.[0]?.stacktrace) {
            event.tags['cancellation.source'] = 'user_ui';
          } else {
            event.tags['cancellation.source'] = 'system';
          }
          
          // Keep the event - let Sentry track cancellations
          return event;
        }

        return event;
      },

      // Minimal ignoreErrors - we handle filtering in beforeSend to allow MCP errors through
      // Network errors are filtered in beforeSend only if they're not MCP-related
      ignoreErrors: [
        // Common errors that don't need tracking (non-MCP)
        'fetch failed',
        'GoogleGenerativeAI',
      ],

      // Enable debug mode in development
      debug: NODE_ENV === 'development',
    });

    // Verify client was created
    const client = Sentry.getClient();
    
    if (client) {
      console.log(`✓ Sentry initialized successfully in ${SENTRY_ENVIRONMENT} environment`);
      console.log('  - Use sentryLogger for errors that need tracking');
      console.log('  - MCP errors will be auto-tagged for easy filtering');
      console.log('  - Tool validation errors will be captured with context');
      console.log('  - HTTP transaction traces disabled (errors only)');
      console.log('  - Cancellation errors tracked with tags (user_ui vs system)');
      return true;
    } else {
      console.error('✗ Sentry client was NOT created after Sentry.init()!');
      return false;
    }
  } catch (error) {
    console.error('Failed to initialize Sentry:', error);
    return false;
  }
}

// Always export Sentry, even if not initialized
// This prevents errors when checking Sentry.Handlers
module.exports = {
  initializeSentry,
  Sentry: Sentry || null,
  isSentryEnabled,
};

