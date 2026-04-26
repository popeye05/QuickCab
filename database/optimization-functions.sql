-- Database optimization functions for QuickCab
-- These functions support the DatabaseOptimizationService

-- Function to execute arbitrary SQL (for index creation)
CREATE OR REPLACE FUNCTION execute_sql(sql TEXT)
RETURNS TEXT AS $
BEGIN
  EXECUTE sql;
  RETURN 'SUCCESS';
EXCEPTION
  WHEN OTHERS THEN
    RETURN 'ERROR: ' || SQLERRM;
END;
$ LANGUAGE plpgsql SECURITY DEFINER;

-- Function to batch update user preferences
CREATE OR REPLACE FUNCTION batch_update_user_preferences(
  updates JSONB
)
RETURNS VOID AS $
DECLARE
  update_record JSONB;
BEGIN
  FOR update_record IN SELECT * FROM jsonb_array_elements(updates)
  LOOP
    UPDATE users 
    SET preferences = (update_record->>'preferences')::JSONB,
        updated_at = NOW()
    WHERE user_id = update_record->>'userId';
  END LOOP;
END;
$ LANGUAGE plpgsql SECURITY DEFINER;

-- Function to get table statistics
CREATE OR REPLACE FUNCTION get_table_stats()
RETURNS TABLE(
  table_name TEXT,
  row_count BIGINT,
  table_size TEXT,
  index_size TEXT,
  total_size TEXT
) AS $
BEGIN
  RETURN QUERY
  SELECT 
    t.table_name::TEXT,
    COALESCE(s.n_tup_ins + s.n_tup_upd + s.n_tup_del, 0) as row_count,
    pg_size_pretty(pg_total_relation_size(c.oid)) as table_size,
    pg_size_pretty(pg_indexes_size(c.oid)) as index_size,
    pg_size_pretty(pg_total_relation_size(c.oid) + pg_indexes_size(c.oid)) as total_size
  FROM information_schema.tables t
  LEFT JOIN pg_class c ON c.relname = t.table_name
  LEFT JOIN pg_stat_user_tables s ON s.relname = t.table_name
  WHERE t.table_schema = 'public' 
    AND t.table_type = 'BASE TABLE'
    AND t.table_name IN ('users', 'ride_history')
  ORDER BY pg_total_relation_size(c.oid) DESC;
END;
$ LANGUAGE plpgsql SECURITY DEFINER;

-- Function to get index usage statistics
CREATE OR REPLACE FUNCTION get_index_stats()
RETURNS TABLE(
  table_name TEXT,
  index_name TEXT,
  index_scans BIGINT,
  tuples_read BIGINT,
  tuples_fetched BIGINT,
  index_size TEXT
) AS $
BEGIN
  RETURN QUERY
  SELECT 
    s.schemaname || '.' || s.relname as table_name,
    s.indexrelname as index_name,
    s.idx_scan as index_scans,
    s.idx_tup_read as tuples_read,
    s.idx_tup_fetch as tuples_fetched,
    pg_size_pretty(pg_relation_size(i.indexrelid)) as index_size
  FROM pg_stat_user_indexes s
  JOIN pg_index i ON i.indexrelid = s.indexrelid
  WHERE s.schemaname = 'public'
    AND s.relname IN ('users', 'ride_history')
  ORDER BY s.idx_scan DESC;
END;
$ LANGUAGE plpgsql SECURITY DEFINER;

-- Function to get slow queries (simplified version)
CREATE OR REPLACE FUNCTION get_slow_queries()
RETURNS TABLE(
  query_text TEXT,
  calls BIGINT,
  total_time DOUBLE PRECISION,
  mean_time DOUBLE PRECISION,
  rows_affected BIGINT
) AS $
BEGIN
  -- Note: pg_stat_statements extension would be needed for real slow query analysis
  -- This is a placeholder that returns empty results since we can't access pg_stat_statements in Supabase
  RETURN QUERY
  SELECT 
    'Query monitoring requires pg_stat_statements extension'::TEXT as query_text,
    0::BIGINT as calls,
    0::DOUBLE PRECISION as total_time,
    0::DOUBLE PRECISION as mean_time,
    0::BIGINT as rows_affected
  WHERE FALSE; -- Returns empty result set
END;
$ LANGUAGE plpgsql SECURITY DEFINER;

-- Function to explain query execution plan
CREATE OR REPLACE FUNCTION explain_query(query_text TEXT)
RETURNS JSONB AS $
DECLARE
  plan_result TEXT[];
  plan_json JSONB;
BEGIN
  -- Execute EXPLAIN (FORMAT JSON) on the query
  EXECUTE 'EXPLAIN (FORMAT JSON, ANALYZE FALSE, BUFFERS FALSE) ' || query_text INTO plan_result;
  
  -- Convert the result to JSONB
  SELECT array_to_string(plan_result, '') INTO plan_json;
  
  RETURN plan_json::JSONB;
EXCEPTION
  WHEN OTHERS THEN
    RETURN jsonb_build_object(
      'error', SQLERRM,
      'message', 'Query analysis failed'
    );
END;
$ LANGUAGE plpgsql SECURITY DEFINER;

-- Function to get connection statistics (simplified)
CREATE OR REPLACE FUNCTION get_connection_stats()
RETURNS JSONB AS $
BEGIN
  -- Supabase manages connections automatically
  -- Return basic information about current session
  RETURN jsonb_build_object(
    'current_database', current_database(),
    'current_user', current_user,
    'session_user', session_user,
    'backend_pid', pg_backend_pid(),
    'connection_info', 'Managed by Supabase connection pooler',
    'max_connections', current_setting('max_connections'),
    'active_connections', (
      SELECT count(*) 
      FROM pg_stat_activity 
      WHERE state = 'active'
    )
  );
END;
$ LANGUAGE plpgsql SECURITY DEFINER;

-- Function to refresh table statistics
CREATE OR REPLACE FUNCTION refresh_table_stats()
RETURNS TEXT AS $
BEGIN
  -- Analyze tables to update statistics
  ANALYZE users;
  ANALYZE ride_history;
  
  RETURN 'Table statistics refreshed successfully';
EXCEPTION
  WHEN OTHERS THEN
    RETURN 'Error refreshing statistics: ' || SQLERRM;
END;
$ LANGUAGE plpgsql SECURITY DEFINER;

-- Function to get query performance recommendations
CREATE OR REPLACE FUNCTION get_performance_recommendations()
RETURNS TABLE(
  recommendation_type TEXT,
  table_name TEXT,
  description TEXT,
  priority INTEGER
) AS $
BEGIN
  RETURN QUERY
  -- Check for tables without primary keys (shouldn't happen with our schema)
  SELECT 
    'missing_primary_key'::TEXT,
    t.table_name::TEXT,
    'Table missing primary key'::TEXT,
    1::INTEGER
  FROM information_schema.tables t
  LEFT JOIN information_schema.table_constraints tc ON tc.table_name = t.table_name 
    AND tc.constraint_type = 'PRIMARY KEY'
  WHERE t.table_schema = 'public' 
    AND t.table_type = 'BASE TABLE'
    AND tc.constraint_name IS NULL
    AND t.table_name IN ('users', 'ride_history')
  
  UNION ALL
  
  -- Check for unused indexes (simplified check)
  SELECT 
    'unused_index'::TEXT,
    s.relname::TEXT,
    'Index ' || s.indexrelname || ' has low usage'::TEXT,
    2::INTEGER
  FROM pg_stat_user_indexes s
  WHERE s.schemaname = 'public'
    AND s.relname IN ('users', 'ride_history')
    AND s.idx_scan < 10 -- Less than 10 scans might indicate unused index
    AND s.indexrelname NOT LIKE '%_pkey' -- Exclude primary key indexes
  
  UNION ALL
  
  -- Check for large tables that might benefit from partitioning
  SELECT 
    'consider_partitioning'::TEXT,
    c.relname::TEXT,
    'Large table might benefit from partitioning'::TEXT,
    3::INTEGER
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relkind = 'r'
    AND c.relname IN ('users', 'ride_history')
    AND pg_total_relation_size(c.oid) > 1073741824 -- 1GB
  
  ORDER BY priority;
END;
$ LANGUAGE plpgsql SECURITY DEFINER;

-- Grant execute permissions to authenticated users
GRANT EXECUTE ON FUNCTION execute_sql(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION batch_update_user_preferences(JSONB) TO authenticated;
GRANT EXECUTE ON FUNCTION get_table_stats() TO authenticated;
GRANT EXECUTE ON FUNCTION get_index_stats() TO authenticated;
GRANT EXECUTE ON FUNCTION get_slow_queries() TO authenticated;
GRANT EXECUTE ON FUNCTION explain_query(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION get_connection_stats() TO authenticated;
GRANT EXECUTE ON FUNCTION refresh_table_stats() TO authenticated;
GRANT EXECUTE ON FUNCTION get_performance_recommendations() TO authenticated;

-- Comments for documentation
COMMENT ON FUNCTION execute_sql(TEXT) IS 'Execute arbitrary SQL statements for index creation and maintenance';
COMMENT ON FUNCTION batch_update_user_preferences(JSONB) IS 'Batch update user preferences for better performance';
COMMENT ON FUNCTION get_table_stats() IS 'Get table size and row count statistics';
COMMENT ON FUNCTION get_index_stats() IS 'Get index usage and size statistics';
COMMENT ON FUNCTION get_slow_queries() IS 'Get slow query statistics (requires pg_stat_statements)';
COMMENT ON FUNCTION explain_query(TEXT) IS 'Get query execution plan for optimization analysis';
COMMENT ON FUNCTION get_connection_stats() IS 'Get database connection statistics';
COMMENT ON FUNCTION refresh_table_stats() IS 'Refresh table statistics for query optimization';
COMMENT ON FUNCTION get_performance_recommendations() IS 'Get automated performance optimization recommendations';