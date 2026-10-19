use super::{
    from_wire,
    predicate::TaskPredicate,
    types::{TaskQuery, TaskQueryError, TaskSort},
};
use basalt_parser::query::{QueryPlan, SourceFilter};

pub struct TaskPlan {
    pub(crate) predicate: TaskPredicate,
    pub(crate) source: Option<SourceFilter>,
    pub(crate) sorts: Vec<TaskSort>,
    pub(crate) limit: Option<usize>,
}
impl TaskPlan {
    pub fn from_query(query: Option<&TaskQuery>) -> Result<Self, TaskQueryError> {
        let predicate = from_wire::from_filters(query.map_or(&[], |q| q.filters.as_slice()))?;
        Ok(Self {
            predicate,
            source: None,
            sorts: query.map_or_else(Vec::new, |q| q.sorts.clone()),
            limit: query.and_then(|q| q.limit),
        })
    }
    pub fn from_dql(plan: &QueryPlan) -> Result<Self, TaskQueryError> {
        let (predicate, source, sorts, limit) = super::from_dql::from_plan(plan)?;
        Ok(Self {
            predicate,
            source,
            sorts,
            limit,
        })
    }
}
