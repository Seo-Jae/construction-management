import { supabase } from '../supabaseClient';
import { wallTemplates, persistedLinks } from './materialWallTakeoff';

export async function loadWallData(project) {
  const [statement, specs, masters] = await Promise.all([
    supabase.rpc('material_wall_source', { p_project: project }),
    supabase.from('unit_price_specs').select(`
      id, detail_category, items:unit_price_spec_items(
        item_name,specification,unit,net_quantity,cost_type,
        material:unit_price_materials(item_name,specification,unit)
      )`).eq('is_active', true).eq('major_category', '벽체').eq('middle_category', 'C_STUD')
      .eq('items.cost_type', 'material').order('sort_order'),
    supabase.from('material_master_items').select('standard_name,specification,unit')
      .eq('is_active', true).eq('unit', 'EA').or('standard_name.ilike.RUNNER*,standard_name.ilike.STUD*'),
  ]);
  if (statement.error || specs.error || masters.error) throw statement.error || specs.error || masters.error;
  const source = statement.data;
  if (!source?.walls?.length) return null;
  const { links, rate, runnerMM, studMM, ...basis } = source;
  return { ...basis, settings: { links, rate, runnerMM, studMM }, templates: wallTemplates(specs.data, masters.data) };
}

export async function saveWallData(project, basis, draft) {
  const { data, error } = await supabase.rpc('save_material_wall_settings', {
    p_project: project, p_version: basis.version, p_counter: basis.counter, p_links: persistedLinks(draft.links),
    p_rate: draft.rate, p_runner_mm: draft.runnerMM, p_stud_mm: draft.studMM,
  });
  if (error) throw error;
  return data;
}
