package demo.data

class ApiUserDataSource {
    fun fetch(id: String): User = TODO()
}

class PostgresUserDataSource {
    fun find(id: String): User? = null
    fun insert(user: User) {}
}
