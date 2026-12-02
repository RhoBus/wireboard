package demo.data

import javax.inject.Inject

class UserRepositoryImpl @Inject constructor(
    private val api: ApiUserDataSource,
    private val db: PostgresUserDataSource,
) : IUserRepository {
    override suspend fun getUserById(id: String): User = db.find(id) ?: api.fetch(id)
    override suspend fun saveUser(user: User) { db.insert(user) }
    private fun mapDto() {}
}
